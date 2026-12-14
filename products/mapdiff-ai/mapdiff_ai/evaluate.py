"""Evaluate a trained checkpoint against the pinned controlled and event splits."""

import argparse
from collections import defaultdict
import json
from pathlib import Path
from statistics import mean

import numpy as np

from .dataset import DATA_DIRECTORY, Example, controlled_examples, oracle_examples, translation_examples
from .geometry import candidate_vector, geometry_iou, simple_baseline
from .model import CLASSES, load_checkpoint, probabilities


def design_matrix(examples: list[Example]) -> tuple[np.ndarray, np.ndarray]:
    features = np.stack([candidate_vector(example.candidate) for example in examples])
    labels = np.asarray([CLASSES.index(example.label) for example in examples], dtype=np.int64)
    return features, labels


def divide(numerator: float, denominator: float) -> float | None:
    return numerator / denominator if denominator else None


def classification_scores(target: list[str], predictions: list[str]) -> dict:
    matrix = np.zeros((len(CLASSES), len(CLASSES)), dtype=int)
    for expected, predicted in zip(target, predictions, strict=True):
        matrix[CLASSES.index(expected), CLASSES.index(predicted)] += 1
    class_scores = {}
    for index, name in enumerate(CLASSES):
        true_positive = int(matrix[index, index])
        false_positive = int(matrix[:, index].sum()) - true_positive
        false_negative = int(matrix[index, :].sum()) - true_positive
        class_scores[name] = {
            "support": true_positive + false_negative,
            "precision": divide(true_positive, true_positive + false_positive),
            "recall": divide(true_positive, true_positive + false_negative),
            "f1": divide(2 * true_positive, 2 * true_positive + false_positive + false_negative),
            "iou": divide(true_positive, true_positive + false_positive + false_negative),
        }
    change_true_positive = int(matrix[1:, 1:].sum())
    false_positive = int(matrix[0, 1:].sum())
    false_negative = int(matrix[1:, 0].sum())
    present_f1 = [scores["f1"] for scores in class_scores.values() if scores["support"]]
    return {
        "sample_count": len(target),
        "labels": list(CLASSES),
        "confusion_matrix": matrix.tolist(),
        "accuracy": divide(int(matrix.trace()), len(target)),
        "macro_f1": mean(present_f1) if present_f1 else None,
        "change_detection": {
            "precision": divide(change_true_positive, change_true_positive + false_positive),
            "recall": divide(change_true_positive, change_true_positive + false_negative),
            "f1": divide(2 * change_true_positive, 2 * change_true_positive + false_positive + false_negative),
            "false_positive_rate": divide(false_positive, int(matrix[0, :].sum())),
            "false_negative_rate": divide(false_negative, int(matrix[1:, :].sum())),
        },
        "per_class": class_scores,
    }


def score_examples(examples: list[Example], predictions: list[str], *, oracle: bool = False) -> dict:
    scores = classification_scores([example.label for example in examples], predictions)
    geometry_metrics = defaultdict(list)
    valid_changes = []
    errors = []
    for example, predicted in zip(examples, predictions, strict=True):
        candidate = example.candidate
        row = {"log_id": example.log_id, "feature_type": candidate.feature.feature_type,
               "expected": example.label, "predicted": predicted}
        if predicted != example.label:
            errors.append(row)
            continue
        if predicted == "unchanged":
            continue
        feature = candidate.before if predicted == "removed" else candidate.after
        if feature is None or (oracle and predicted == "added"):
            continue
        distance = feature.geometry.centroid.distance(example.reference.centroid)
        overlap = geometry_iou(feature.geometry, example.reference)
        geometry_metrics[predicted].append((distance, overlap))
        valid_changes.append({**row, "centroid_error_m": distance, "geometry_iou": overlap})
    scores["geospatial"] = {
        name: {
            "correctly_classified_with_geometry": len(values),
            "mean_centroid_error_m": mean(distance for distance, _ in values),
            "mean_geometry_iou": mean(overlap for _, overlap in values),
        }
        for name, values in geometry_metrics.items()
    }
    scores["examples"] = {
        "highest_overlap": sorted(valid_changes, key=lambda row: -row["geometry_iou"])[:2],
        "lowest_overlap": sorted(valid_changes, key=lambda row: row["geometry_iou"])[:2],
        "classification_failures": errors[:6],
    }
    return scores


def evaluate_splits(model, split_examples: dict, threshold: float, oracle_metadata: dict) -> dict:
    result = {}
    for split, examples in split_examples.items():
        inputs, _ = design_matrix(examples)
        predictions = [CLASSES[index] for index in probabilities(model, inputs).argmax(axis=1)]
        baseline = [simple_baseline(example.candidate, threshold) for example in examples]
        result[split] = {
            "logs": len({example.log_id for example in examples}),
            "model": score_examples(examples, predictions, oracle=split == "oracle_test"),
            "non_ml": score_examples(examples, baseline, oracle=split == "oracle_test"),
        }
    result["oracle_test"]["data"] = oracle_metadata
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--data-dir", type=Path, default=DATA_DIRECTORY / "tbv")
    parser.add_argument("--seed", type=int, default=426)
    parser.add_argument("--max-features-per-log", type=int, default=120)
    parser.add_argument("--baseline-threshold", type=float, required=True)
    options = parser.parse_args()
    model, version = load_checkpoint(options.checkpoint)
    splits = controlled_examples(
        options.data_dir, seed=options.seed, max_features_per_log=options.max_features_per_log,
    )
    splits["translation_test"] = translation_examples(splits["test"], options.seed)
    oracle, metadata = oracle_examples(options.data_dir)
    splits["oracle_test"] = oracle
    print(json.dumps(
        {"model_version": version, "splits": evaluate_splits(model, splits, options.baseline_threshold, metadata)},
        indent=2, allow_nan=False,
    ))
