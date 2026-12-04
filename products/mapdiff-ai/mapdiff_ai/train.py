"""Train the MapDiff vector change classifier and write a versioned report."""

import argparse
from copy import deepcopy
from datetime import UTC, datetime
from hashlib import sha256
import json
from pathlib import Path
from time import perf_counter

import torch
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

from .dataset import DATA_DIRECTORY, MANIFEST, SUBSET_VERSION, controlled_examples, oracle_examples
from .evaluate import classification_scores, design_matrix, evaluate_splits
from .geometry import FEATURE_NAMES, simple_baseline
from .model import CLASSES, MODEL_ARCHITECTURE, GeometryChangeNet, choose_device, probabilities

ARTIFACTS = Path(__file__).resolve().parents[1] / "artifacts"
DEFAULT_EPOCHS = 24
DEFAULT_SEED = 426
DEFAULT_CAP = 120
DEFAULT_BATCH = 256
DEFAULT_LEARNING_RATE = 0.002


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


def store(output: Path, model, report: dict) -> None:
    output.mkdir(parents=True, exist_ok=True)
    path = output / "checkpoint.pt"
    temporary = path.with_suffix(".tmp")
    torch.save(
        {"architecture": MODEL_ARCHITECTURE, "feature_names": FEATURE_NAMES, "classes": CLASSES,
         "version": report["model_version"], "state_dict": model.state_dict()},
        temporary,
    )
    temporary.replace(path)
    report["checkpoint_sha256"] = sha256(path.read_bytes()).hexdigest()
    report_path = output / "metrics.json"
    temporary_report = report_path.with_suffix(".tmp")
    temporary_report.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    temporary_report.replace(report_path)


def train(options) -> dict:
    if options.epochs < 1 or options.batch_size < 1 or options.max_features_per_log < 1:
        raise ValueError("Epochs, batch size, and features per log must be positive")
    torch.set_num_threads(1)
    torch.manual_seed(options.seed)
    device = choose_device(options.device)
    started = perf_counter()
    splits = controlled_examples(
        options.data_dir, seed=options.seed, max_features_per_log=options.max_features_per_log,
    )
    source_data_seconds = perf_counter() - started
    matrices = {split: design_matrix(splits[split]) for split in ("train", "validation")}
    train_features, train_targets = (torch.from_numpy(value) for value in matrices["train"])
    val_features, val_targets = (torch.from_numpy(value).to(device) for value in matrices["validation"])
    loader = DataLoader(
        TensorDataset(train_features, train_targets),
        batch_size=options.batch_size,
        shuffle=True,
        generator=torch.Generator().manual_seed(options.seed),
    )
    model = GeometryChangeNet().to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=options.learning_rate)
    criterion = nn.CrossEntropyLoss()
    best_loss = float("inf")
    best_epoch = 0
    best_weights = None
    history = []
    training_started = perf_counter()
    for epoch in range(1, options.epochs + 1):
        model.train()
        for inputs, targets in loader:
            optimizer.zero_grad()
            loss = criterion(model(inputs.to(device)), targets.to(device))
            loss.backward()
            optimizer.step()
        model.eval()
        train_metrics = evaluate_loss(model, train_features.to(device), train_targets.to(device), criterion)
        validation_metrics = evaluate_loss(model, val_features, val_targets, criterion)
        history.append({"epoch": epoch, "train": train_metrics, "validation": validation_metrics})
        if validation_metrics["loss"] < best_loss:
            best_loss = validation_metrics["loss"]
            best_epoch = epoch
            best_weights = deepcopy(model.state_dict())
        print(
            f"epoch {epoch:02d} train loss {train_metrics['loss']:.4f} "
            f"validation loss {validation_metrics['loss']:.4f}",
            flush=True,
        )
    training_seconds = perf_counter() - training_started
    model.load_state_dict(best_weights)
    model.cpu().eval()
    weight_hash = sha256()
    weight_hash.update(MANIFEST.read_bytes())
    weight_hash.update(MODEL_ARCHITECTURE.encode())
    for value in model.state_dict().values():
        weight_hash.update(value.numpy().tobytes())
    version = f"mapdiff-geometry-v1-{weight_hash.hexdigest()[:12]}"
    threshold = choose_baseline_threshold(splits["validation"])
    oracle, oracle_metadata = oracle_examples(options.data_dir)
    splits["oracle_test"] = oracle
    scores = evaluate_splits(model, splits, threshold, oracle_metadata)
    probe = matrices["validation"][0][:128]
    probabilities(model, probe)
    benchmark_started = perf_counter()
    benchmark_iterations = 50
    for _ in range(benchmark_iterations):
        probabilities(model, probe)
    elapsed_ms = (perf_counter() - benchmark_started) * 1000
    report = {
        "model_version": version,
        "architecture": MODEL_ARCHITECTURE,
        "training_source": SUBSET_VERSION,
        "trained_at": datetime.now(UTC).isoformat(),
        "config": {
            "device": str(device), "torch_version": str(torch.__version__), "seed": options.seed,
            "epochs": options.epochs, "batch_size": options.batch_size, "learning_rate": options.learning_rate,
            "max_features_per_log": options.max_features_per_log,
            "selected_epoch": best_epoch, "baseline_threshold_m": threshold,
            "data_manifest_sha256": sha256(MANIFEST.read_bytes()).hexdigest(),
            "parameter_count": sum(parameter.numel() for parameter in model.parameters()),
        },
        "history": history,
        "splits": scores,
        "timings": {
            "controlled_dataset_seconds": source_data_seconds,
            "training_seconds": training_seconds,
            "mean_cpu_model_forward_ms": elapsed_ms / benchmark_iterations,
            "forward_batch_size": len(probe),
        },
    }
    store(options.output, model, report)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DATA_DIRECTORY / "tbv")
    parser.add_argument("--output", type=Path, default=ARTIFACTS)
    parser.add_argument("--device", choices=["auto", "cpu", "mps"], default="auto")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    parser.add_argument("--epochs", type=int, default=DEFAULT_EPOCHS)
    parser.add_argument("--batch-size", type=int, default=DEFAULT_BATCH)
    parser.add_argument("--learning-rate", type=float, default=DEFAULT_LEARNING_RATE)
    parser.add_argument("--max-features-per-log", type=int, default=DEFAULT_CAP)
    args = parser.parse_args()
    result = train(args)
    print(f"Saved {result['model_version']} with held-out accuracy {result['splits']['test']['model']['accuracy']:.4f}")
