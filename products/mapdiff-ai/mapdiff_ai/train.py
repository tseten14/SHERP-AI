"""Train the MapDiff vector change classifier and write a versioned report."""

import argparse
from copy import deepcopy
from datetime import UTC, datetime
from hashlib import sha256
import json
from pathlib import Path
from time import perf_counter

import torch
from shapely.geometry import LineString, box
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

from .dataset import (
    DATA_DIRECTORY, MANIFEST, SUBSET_VERSION, controlled_examples, oracle_examples, translation_examples,
)
from .evaluate import classification_scores, design_matrix, evaluate_splits
from .geometry import FEATURE_NAMES, Candidate, Feature, candidate_vector, simple_baseline
from .model import CLASSES, MODEL_ARCHITECTURE, GeometryChangeNet, choose_device, load_checkpoint, probabilities

ARTIFACTS = Path(__file__).resolve().parents[1] / "artifacts"
DEFAULT_EPOCHS = 24
DEFAULT_SEED = 426
DEFAULT_CAP = 120
DEFAULT_BATCH = 256
DEFAULT_LEARNING_RATE = 0.002
DEFAULT_TUNE_EPOCHS = 64
DEFAULT_TUNE_RATE = 0.001


@torch.inference_mode()
def evaluate_loss(model, inputs, targets, criterion):
    output = model(inputs)
    return {
        "loss": float(criterion(output, targets).item()),
        "accuracy": float((output.argmax(dim=1) == targets).float().mean().item()),
    }


def choose_baseline_threshold(examples):
    labels = [example.label for example in examples]
    thresholds = (0.35, 0.50, 0.65, 0.80, 1.0, 1.25, 1.5, 2.0)
    results = []
    for threshold in thresholds:
        predictions = [simple_baseline(example.candidate, threshold) for example in examples]
        results.append((classification_scores(labels, predictions)["macro_f1"], threshold))
    return max(results)[1]


def store(output: Path, model, report: dict, *, portable: bool = False) -> None:
    output.mkdir(parents=True, exist_ok=True)
    path = output / ("checkpoint.json" if portable else "checkpoint.pt")
    temporary = path.with_suffix(".tmp")
    weights = model.state_dict()
    payload = {"architecture": MODEL_ARCHITECTURE, "feature_names": FEATURE_NAMES, "classes": CLASSES,
               "version": report["model_version"], "state_dict": weights}
    if portable:
        payload["state_dict"] = {key: value.tolist() for key, value in weights.items()}
        temporary.write_text(json.dumps(payload, allow_nan=False, separators=(",", ":")) + "\n")
    else:
        torch.save(payload, temporary)
    temporary.replace(path)
    report["checkpoint_sha256"] = sha256(path.read_bytes()).hexdigest()
    report_path = output / "metrics.json"
    temporary_report = report_path.with_suffix(".tmp")
    temporary_report.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    temporary_report.replace(report_path)


def fit(model, training, validation, *, epochs, learning_rate, batch_size, seed, device, fine_tune=False):
    """Optimize a copy. Fine-tuning may retain epoch zero if validation gets worse."""
    if epochs < 1 or batch_size < 1 or not 0 < learning_rate < 1:
        raise ValueError("Use positive epochs, batch size and a learning rate between zero and one")
    model = deepcopy(model).to(device)
    train_x, train_y = (torch.from_numpy(value) for value in training)
    val_x, val_y = (torch.from_numpy(value).to(device) for value in validation)
    loader = DataLoader(
        TensorDataset(train_x, train_y), batch_size=batch_size, shuffle=True,
        generator=torch.Generator().manual_seed(seed),
    )
    optimizer = torch.optim.AdamW(model.parameters(), lr=learning_rate)
    criterion = nn.CrossEntropyLoss()
    best_loss, best_epoch, best_weights = float("inf"), 0, None
    history = []
    for epoch in range(0 if fine_tune else 1, epochs + 1):
        if epoch:
            model.train()
            for inputs, targets in loader:
                optimizer.zero_grad()
                loss = criterion(model(inputs.to(device)), targets.to(device))
                loss.backward()
                optimizer.step()
        model.eval()
        train_metrics = evaluate_loss(model, train_x.to(device), train_y.to(device), criterion)
        val_metrics = evaluate_loss(model, val_x, val_y, criterion)
        history.append({"epoch": epoch, "train": train_metrics, "validation": val_metrics})
        if val_metrics["loss"] < best_loss:
            best_loss = val_metrics["loss"]
            best_epoch = epoch
            best_weights = deepcopy(model.state_dict())
    if best_weights is None:
        raise ValueError("Training produced no finite validation loss")
    model.load_state_dict(best_weights)
    return model.cpu().eval(), {
        "epochs": epochs, "learning_rate": learning_rate, "selected_epoch": best_epoch,
        "train_count": len(train_y), "validation_count": len(val_y), "history": history,
    }


def version_of(model) -> str:
    digest = sha256(MANIFEST.read_bytes())
    digest.update(MODEL_ARCHITECTURE.encode())
    for value in model.state_dict().values():
        digest.update(value.cpu().numpy().tobytes())
    return f"mapdiff-geometry-v2-{digest.hexdigest()[:12]}"


def prepare(data_dir, *, seed=DEFAULT_SEED, cap=DEFAULT_CAP):
    splits = controlled_examples(data_dir, seed=seed, max_features_per_log=cap)
    shifts = {key: translation_examples(value, seed) for key, value in splits.items()}
    return splits, shifts


def lab_inputs():
    """Encode sample geometries once with the serving vectorizer. The browser runs both networks."""
    step = 0.05
    samples = {"step": step, "length": 12, "width": 3.6}
    for kind in ("crosswalk", "lane_boundary"):
        def feature(offset):
            geometry = (box(offset, 0, offset + samples["width"], samples["length"])
                        if kind == "crosswalk" else LineString([(0, offset), (samples["length"], offset)]))
            return Feature("sample", kind, geometry)

        original = feature(0)
        samples[kind] = {
            "both": [candidate_vector(Candidate(original, feature(i * step))).tolist() for i in range(55)],
            "map": candidate_vector(Candidate(original, None)).tolist(),
            "survey": candidate_vector(Candidate(None, original)).tolist(),
        }
    return samples


def release(model, base_model, stages, splits, shifts, *, data_dir, output, seed, cap, batch_size, device):
    """Evaluate the validation-selected models, then reload and verify the serving checkpoint."""
    threshold = choose_baseline_threshold(splits["validation"] + shifts["validation"])
    oracle, metadata = oracle_examples(data_dir)
    sets = {**splits, "translation_test": shifts["test"], "oracle_test": oracle}
    scores = evaluate_splits(model, sets, threshold, metadata)
    for split in ("test", "translation_test"):
        inputs, targets = design_matrix(sets[split])
        predicted = probabilities(base_model, inputs).argmax(axis=1)
        scores[split]["before_tuning"] = classification_scores(
            [CLASSES[idx] for idx in targets], [CLASSES[idx] for idx in predicted],
        )
    probe = design_matrix(splits["validation"][:128])[0]
    expected = probabilities(model, probe)
    started = perf_counter()
    for _ in range(50):
        probabilities(model, probe)
    mean_ms = (perf_counter() - started) * 1000 / 50
    report = {
        "model_version": version_of(model), "parent_version": version_of(base_model),
        "architecture": MODEL_ARCHITECTURE, "training_source": SUBSET_VERSION,
        "trained_at": datetime.now(UTC).isoformat(),
        "config": {
            "device": str(device), "torch_version": str(torch.__version__), "seed": seed,
            "batch_size": batch_size, "max_features_per_log": cap, "baseline_threshold_m": threshold,
            "data_manifest_sha256": sha256(MANIFEST.read_bytes()).hexdigest(),
            "parameter_count": sum(parameter.numel() for parameter in model.parameters()),
        },
        "stages": stages, "splits": scores,
        "source_credit": "Argoverse 2 Trust, but Verify (TbV) · CC BY-NC-SA 4.0",
        "scope": "Controlled edits of aligned vectors. Event observations are reconstructed from labels.",
        "timings": {"mean_cpu_model_forward_ms": mean_ms, "forward_batch_size": len(probe)},
    }
    output.mkdir(parents=True, exist_ok=True)
    lab = {"samples": lab_inputs(), "parent_version": report["parent_version"],
           "base": {key: value.tolist() for key, value in base_model.state_dict().items()}}
    lab_path = output / "lab.json"
    lab_path.write_text(json.dumps(lab, allow_nan=False, separators=(",", ":")) + "\n")
    report["lab_sha256"] = sha256(lab_path.read_bytes()).hexdigest()
    store(output, model, report, portable=True)
    restored, version = load_checkpoint(output / "checkpoint.json")
    if version != report["model_version"] or not (expected == probabilities(restored, probe)).all():
        raise RuntimeError("Reloaded model did not reproduce the validation predictions")
    return report


def train(options) -> dict:
    torch.set_num_threads(1)
    torch.manual_seed(options.seed)
    device = choose_device(options.device)
    splits, shifts = prepare(options.data_dir, seed=options.seed, cap=options.max_features_per_log)
    settings = {"seed": options.seed, "device": device, "batch_size": options.batch_size}
    base_model, first = fit(
        GeometryChangeNet(), design_matrix(splits["train"]), design_matrix(splits["validation"]),
        epochs=options.epochs, learning_rate=options.learning_rate, **settings,
    )
    tuned, second = fit(
        base_model, design_matrix(splits["train"] + shifts["train"]),
        design_matrix(splits["validation"] + shifts["validation"]), fine_tune=True,
        epochs=options.tune_epochs, learning_rate=options.tune_learning_rate, **settings,
    )
    return release(tuned, base_model, {"base": first, "fine_tune": second}, splits, shifts,
                   data_dir=options.data_dir, output=options.output, cap=options.max_features_per_log, **settings)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DATA_DIRECTORY / "tbv")
    parser.add_argument("--output", type=Path, default=ARTIFACTS / "experiment")
    parser.add_argument("--device", choices=["auto", "cpu", "mps"], default="auto")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    parser.add_argument("--epochs", type=int, default=DEFAULT_EPOCHS)
    parser.add_argument("--batch-size", type=int, default=DEFAULT_BATCH)
    parser.add_argument("--learning-rate", type=float, default=DEFAULT_LEARNING_RATE)
    parser.add_argument("--max-features-per-log", type=int, default=DEFAULT_CAP)
    parser.add_argument("--tune-epochs", type=int, default=DEFAULT_TUNE_EPOCHS)
    parser.add_argument("--tune-learning-rate", type=float, default=DEFAULT_TUNE_RATE)
    args = parser.parse_args()
    result = train(args)
    print(f"Saved {result['model_version']} with held-out accuracy {result['splits']['test']['model']['accuracy']:.4f}")
