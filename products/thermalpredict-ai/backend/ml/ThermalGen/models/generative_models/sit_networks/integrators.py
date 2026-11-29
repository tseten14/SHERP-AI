import os

import numpy as np
import torch as th
import torch.nn as nn
from torchdiffeq import odeint
from functools import partial
from tqdm import tqdm

# torchdiffeq adaptive solvers keep timestep state in float64 on-device; Adams coeffs are float64 buffers
# moved to y0.device — both break MPS. Only these fixed-grid methods stay in y0.dtype on MPS.
_MPS_SAFE_ODE = frozenset({"euler", "midpoint", "heun2", "heun3", "rk4"})


def _ode_method_for_device(device: th.device, requested: str) -> str:
    req = (requested or "dopri5").strip().lower()
    env = (os.environ.get("THERMALGEN_ODE_METHOD_MPS") or "").strip().lower()
    if env:
        return env
    on_mps = getattr(device, "type", None) == "mps" or str(device).startswith("mps")
    if on_mps and req not in _MPS_SAFE_ODE:
        return "rk4"
    return req


class sde:
    """SDE solver class"""
    def __init__(
        self, 
        drift,
        diffusion,
        *,
        t0,
        t1,
        num_steps,
        sampler_type,
    ):
        assert t0 < t1, "SDE sampler has to be in forward time"

        self.num_timesteps = num_steps
        # float64 time grids break MPS when moved to the latent device.
        self.t = th.linspace(t0, t1, num_steps, dtype=th.float32)
        self.dt = self.t[1] - self.t[0]
        self.drift = drift
        self.diffusion = diffusion
        self.sampler_type = sampler_type

    def __Euler_Maruyama_step(self, x, mean_x, t, model, **model_kwargs):
        w_cur = th.randn(x.size()).to(x)
        t = th.as_tensor(t, device=x.device, dtype=x.dtype)
        t = th.ones(x.size(0), device=x.device, dtype=x.dtype) * t.reshape(())
        dt = self.dt.to(device=x.device, dtype=x.dtype)
        dw = w_cur * th.sqrt(dt)
        drift = self.drift(x, t, model, **model_kwargs)
        diffusion = self.diffusion(x, t)
        mean_x = x + drift * dt
        x = mean_x + th.sqrt(2 * diffusion) * dw
        return x, mean_x
    
    def __Heun_step(self, x, _, t, model, **model_kwargs):
        w_cur = th.randn(x.size()).to(x)
        dt = self.dt.to(device=x.device, dtype=x.dtype)
        dw = w_cur * th.sqrt(dt)
        t0 = th.as_tensor(t, device=x.device, dtype=x.dtype).reshape(())
        t_cur = th.ones(x.size(0), device=x.device, dtype=x.dtype) * t0
        diffusion = self.diffusion(x, t_cur)
        xhat = x + th.sqrt(2 * diffusion) * dw
        K1 = self.drift(xhat, t_cur, model, **model_kwargs)
        xp = xhat + dt * K1
        dt_b = dt.reshape(())
        K2 = self.drift(xp, t_cur + dt_b, model, **model_kwargs)
        return xhat + 0.5 * dt * (K1 + K2), xhat # at last time point we do not perform the heun step

    def __forward_fn(self):
        """TODO: generalize here by adding all private functions ending with steps to it"""
        sampler_dict = {
            "Euler": self.__Euler_Maruyama_step,
            "Heun": self.__Heun_step,
        }

        try:
            sampler = sampler_dict[self.sampler_type]
        except:
            raise NotImplementedError("Smapler type not implemented.")
    
        return sampler

    def sample(self, init, model, **model_kwargs):
        """forward loop of sde"""
        x = init
        mean_x = init 
        samples = []
        sampler = self.__forward_fn()
        for ti in self.t[:-1]:
            with th.no_grad():
                x, mean_x = sampler(x, mean_x, ti, model, **model_kwargs)
                samples.append(x)

        return samples

class ode:
    """ODE solver class"""
    def __init__(
        self,
        drift,
        *,
        t0,
        t1,
        sampler_type,
        num_steps,
        atol,
        rtol,
    ):
        assert t0 < t1, "ODE sampler has to be in forward time"

        self.drift = drift
        self.t = th.linspace(t0, t1, num_steps, dtype=th.float32)
        self.atol = atol
        self.rtol = rtol
        self.sampler_type = sampler_type

    def sample(self, x, model, **model_kwargs):
        
        device = x[0].device if isinstance(x, tuple) else x.device
        dtype = x[0].dtype if isinstance(x, tuple) else x.dtype

        def _fn(t, x_state):
            # torchdiffeq may pass float64 time; MPS does not support float64.
            if isinstance(t, th.Tensor):
                t_s = t.to(device=device, dtype=dtype).reshape(())
            else:
                t_s = th.tensor(t, device=device, dtype=dtype)
            if isinstance(x_state, tuple):
                n = x_state[0].size(0)
            else:
                n = x_state.size(0)
            t_batch = th.ones(n, device=device, dtype=dtype) * t_s
            model_output = self.drift(x_state, t_batch, model, **model_kwargs)
            return model_output

        t = self.t.to(device=device, dtype=dtype)
        atol = [self.atol] * len(x) if isinstance(x, tuple) else [self.atol]
        rtol = [self.rtol] * len(x) if isinstance(x, tuple) else [self.rtol]
        method = _ode_method_for_device(device, self.sampler_type)
        samples = odeint(
            _fn,
            x,
            t,
            method=method,
            atol=atol,
            rtol=rtol,
        )
        return samples