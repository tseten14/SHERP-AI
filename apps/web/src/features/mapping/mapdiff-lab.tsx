"use client";

import { useState } from "react";
import { StudioIcon } from "@/components/studio-icon";
import { downloadJson } from "./download";
import {
  classes,
  classifySample,
  report,
  samples,
  type Marking,
  type Presence,
} from "./mapdiff-model";
import styles from "./mapdiff-lab.module.css";

const notebook =
  "https://github.com/tseten14/SHERP-AI/blob/main/products/mapping/mapdiff-ai/MapDiff_AI.ipynb";
const percent = (value: number) => (value * 100).toFixed(2) + "%";
const count = (value: number) => value.toLocaleString("en-US");
const score = (value: number) =>
  value > 0.9995
    ? ">99.9%"
    : value < 0.0005
      ? "<0.1%"
      : (value * 100).toFixed(1) + "%";

function Street({
  kind,
  presence,
  shift,
}: {
  kind: Marking;
  presence: Presence;
  shift: number;
}) {
  const crossing = kind === "crosswalk";
  const x = 320 - samples.width * 10;
  function mark(survey: boolean) {
    const delta = survey ? shift * 20 : 0;
    const stroke = survey ? "#61efcf" : "#9bcaff";
    return crossing ? (
      <g transform={"translate(" + (x + delta) + " 40)"}>
        <rect
          width={samples.width * 20}
          height="240"
          fill={stroke}
          fillOpacity=".15"
          stroke={stroke}
          strokeWidth="3"
          strokeDasharray={survey ? undefined : "8 5"}
        />
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            d={"M4 " + (i * 20 + 10) + "h64"}
            stroke={stroke}
            strokeOpacity={survey ? ".78" : ".42"}
            strokeWidth="10"
          />
        ))}
      </g>
    ) : (
      <path
        d={"M200 " + (160 - delta) + "h240"}
        stroke={stroke}
        strokeWidth={survey ? "6" : "10"}
        strokeDasharray={survey ? undefined : "14 7"}
      />
    );
  }
  return (
    <svg
      className={styles.street}
      viewBox="0 0 640 320"
      role="img"
      aria-label={
        (crossing ? "Crosswalk" : "Lane boundary") +
        (presence === "both"
          ? " displaced by " + shift.toFixed(2) + " metres"
          : " in the " + presence + " only")
      }
    >
      <defs>
        <pattern
          id="md-sidewalk"
          width="56"
          height="40"
          patternUnits="userSpaceOnUse"
        >
          <rect width="56" height="40" fill="#405164" stroke="#324253" />
        </pattern>
        <pattern
          id="md-grid"
          width="20"
          height="20"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M20 0H0V20"
            fill="none"
            stroke="#8bb1d1"
            strokeOpacity=".16"
          />
        </pattern>
      </defs>
      <rect width="640" height="320" fill="url(#md-sidewalk)" />
      <path
        d="M0 40H640V280H0Z"
        fill="#1b2d40"
        stroke="#a9b4c3"
        strokeWidth="3"
      />
      <path d="M0 60H640 M0 260H640" stroke="#9aabbe" strokeWidth="2" />
      <path
        d={
          crossing
            ? "M0 156H243 M0 164H243 M455 156H640 M455 164H640"
            : "M0 160H186 M454 160H640"
        }
        stroke={crossing ? "#e4b467" : "#d2dfeb"}
        strokeWidth="3"
        strokeDasharray={crossing ? undefined : "32 20"}
      />
      {crossing && (
        <path d="M245 174V258 M453 62V146" stroke="#b9c7d5" strokeWidth="7" />
      )}
      <rect width="640" height="320" fill="url(#md-grid)" />
      {presence !== "survey" && mark(false)}
      {presence !== "map" && mark(true)}
      <g stroke="#fff" strokeWidth="2">
        <path d="M25 225V235H125V225" fill="none" />
        <path
          d="M572 96H542L552 86M542 96L552 106 M68 216H98L88 206M98 216L88 226"
          fill="none"
          transform="translate(0 -22)"
          opacity=".55"
        />
      </g>
      <text x="75" y="254" textAnchor="middle" fontSize="17" fill="#fff">
        5 m
      </text>
    </svg>
  );
}

export function ModelLab() {
  const [kind, setKind] = useState<Marking>("crosswalk");
  const [presence, setPresence] = useState<Presence>("both");
  const [position, setPosition] = useState(16);
  const shift = presence === "both" ? position * samples.step : 0;
  const result = classifySample(kind, presence, position);
  return (
    <section className={styles.lab} aria-label="Interactive model lab">
      <div className={styles.experiment}>
        <div className={styles.inputs}>
          <div className={styles.row}>
            <h3>Test a survey change</h3>
            <select
              aria-label="Feature type"
              value={kind}
              onChange={(e) => setKind(e.target.value as Marking)}
            >
              <option value="crosswalk">Crosswalk</option>
              <option value="lane_boundary">Lane boundary</option>
            </select>
          </div>
          <Street kind={kind} presence={presence} shift={shift} />
          <div className={styles.keys}>
            <span>Original map</span>
            <span>Survey</span>
          </div>
          <div className={styles.row}>
            <div
              className={styles.switch}
              role="group"
              aria-label="Feature present in"
            >
              {(["both", "map", "survey"] as const).map((key, i) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={presence === key}
                  onClick={() => setPresence(key)}
                >
                  {["Both", "Map only", "Survey only"][i]}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={styles.reset}
              onClick={() => {
                setKind("crosswalk");
                setPresence("both");
                setPosition(16);
              }}
            >
              Reset sample
            </button>
          </div>
          <label className={styles.slider}>
            <span>
              Survey shift{" "}
              <strong>
                {presence === "both"
                  ? shift.toFixed(2) + " m"
                  : "Single source"}
              </strong>
            </span>
            <input
              type="range"
              min={0}
              max={samples[kind].both.length - 1}
              step={1}
              aria-label="Survey shift"
              aria-valuetext={
                presence === "both"
                  ? shift.toFixed(2) + " metres"
                  : "Single source"
              }
              value={position}
              disabled={presence !== "both"}
              onChange={(e) => setPosition(e.target.valueAsNumber)}
            />
          </label>
        </div>
        <div className={styles.result}>
          <h3>Fine-tuned prediction</h3>
          <div role="status" className={styles.verdict}>
            <strong>{result.tuned.label}</strong>
            <span>{score(Math.max(...result.tuned.scores))} score</span>
          </div>
          <p>
            {presence === "both"
              ? result.base.label !== result.tuned.label
                ? `At ${shift.toFixed(2)} m, the base model predicts “${result.base.label}”. Fine-tuning changes the prediction to “${result.tuned.label}”.`
                : "Both models agree. Move the slider to see where their predictions change."
              : presence === "map"
                ? "A missing marking needs complete survey coverage before removal can be proposed."
                : "A new marking must fall inside the mapped area before it can be proposed."}
          </p>
          <table
            className={styles.scores}
            aria-label="Class scores before and after fine-tuning"
          >
            <thead>
              <tr>
                <th>Class</th>
                <th>Base</th>
                <th>Fine-tuned</th>
              </tr>
            </thead>
            <tbody>
              {classes.map((name, i) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  {[result.base, result.tuned].map((model, index) => (
                    <td key={index} data-best={model.label === name}>
                      {score(model.scores[i])}
                      <span className={styles.bar}>
                        <i style={{ width: model.scores[i] * 100 + "%" }} />
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Both models run here on sample vectors. Scores are uncalibrated.
            This experiment never changes a published map.
          </p>
        </div>
      </div>
      <div className={styles.row}>
        <span>
          PyTorch · {count(report.config.parameter_count)} parameters ·{" "}
          {report.model_version}
        </span>
        <a href={notebook} target="_blank" rel="noreferrer">
          Open training notebook ↗
        </a>
      </div>
    </section>
  );
}

type Stage = typeof report.stages.base;
function History({ stage, title }: { stage: Stage; title: string }) {
  const { history, selected_epoch: best } = stage;
  const [epoch, setEpoch] = useState(best);
  const current = history.find((row) => row.epoch === epoch)!;
  const first = history[0].epoch;
  const x = (e: number) =>
    58 + (430 * (e - first)) / Math.max(1, stage.epochs - first);
  const y = (loss: number) => 8 - Math.log10(Math.max(0.0001, loss)) * 36;
  return (
    <div className={styles.history}>
      <h3>{title}</h3>
      <p>
        {count(stage.train_count)} training cases · AdamW at{" "}
        {stage.learning_rate} · selected epoch {best}
      </p>
      <svg
        viewBox="0 0 500 160"
        role="img"
        aria-label={title + " loss on a logarithmic scale"}
      >
        {[0, 1, 2, 3, 4].map((n) => (
          <g key={n} transform={`translate(0 ${8 + n * 36})`}>
            <text
              x="49"
              y="4"
              fill="var(--color-muted)"
              textAnchor="end"
              fontSize="13"
            >
              {(10 ** -n).toFixed(n)}
            </text>
            <path
              d="M58 0h430"
              stroke="var(--color-line)"
              strokeDasharray="3 4"
            />
          </g>
        ))}
        <path
          d={"M" + x(epoch) + " 4v152"}
          stroke="var(--color-muted)"
          strokeDasharray="4 3"
        />
        {(["train", "validation"] as const).map((key) => (
          <g
            key={key}
            stroke={key === "train" ? "var(--ui-blue)" : "var(--color-signal)"}
          >
            <polyline
              fill="none"
              strokeWidth="2.5"
              strokeDasharray={key === "train" ? "6 3" : undefined}
              points={history
                .map((h) => x(h.epoch) + "," + y(h[key].loss))
                .join(" ")}
            />
            <circle
              cx={x(epoch)}
              cy={y(current[key].loss)}
              r="4"
              strokeWidth="2.5"
              fill="var(--color-raised)"
            />
          </g>
        ))}
      </svg>
      <input
        type="range"
        aria-label={title + " epoch"}
        min={first}
        max={stage.epochs}
        value={epoch}
        onChange={(e) => setEpoch(e.target.valueAsNumber)}
      />
      <div className={styles.readout}>
        <b>Epoch {epoch}</b>
        <span>Train {current.train.loss.toFixed(5)}</span>
        <span>Validation {current.validation.loss.toFixed(5)}</span>
      </div>
    </div>
  );
}

export function TrainingResults() {
  const { test, translation_test: shifts, oracle_test: oracle } = report.splits;
  return (
    <section className={styles.lab} aria-label="Training results">
      <div className={styles.row}>
        <h3 className="studio-heading">
          <StudioIcon name="code" tone="violet" />
          Training and fine-tuning
        </h3>
        <div className={styles.actions}>
          <a href={notebook} target="_blank" rel="noreferrer">
            Open training notebook ↗
          </a>
          <button
            type="button"
            onClick={() => downloadJson(report.model_version + ".json", report)}
          >
            Download results
          </button>
        </div>
      </div>
      <p>
        The notebook trains two 32-unit hidden layers on 11 geometry
        measurements to predict four classes, then fine-tunes the network on
        markings that move without changing shape. Explore each epoch’s
        cross-entropy loss on a log scale. Lower is better.
      </p>
      <div className={styles.phases}>
        <History stage={report.stages.base} title="Base training" />
        <History stage={report.stages.fine_tune} title="Fine-tuning" />
      </div>
      <p>
        We train on Austin, Miami and Pittsburgh and select the epoch with the
        lowest loss on Detroit. Fine-tuning starts at epoch zero with the base
        weights and a larger validation set.
      </p>
      <div className={styles.findings}>
        <section>
          <h3>Held-out accuracy</h3>
          <p>Washington, D.C. and Palo Alto · {test.logs} test logs</p>
          <div className={styles.scroll}>
            <table aria-label="Held-out accuracy">
              <thead>
                <tr>
                  <th>Test</th>
                  <th>Cases</th>
                  <th>Rules</th>
                  <th>Base</th>
                  <th>Tuned</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Mixed edits", test],
                    ["Rigid shifts", shifts],
                  ] as const
                ).map(([title, group]) => (
                  <tr key={title}>
                    <th scope="row">{title}</th>
                    <td>{count(group.model.sample_count)}</td>
                    <td>{percent(group.non_ml.accuracy)}</td>
                    <td>{percent(group.before_tuning.accuracy)}</td>
                    <td>
                      <strong>{percent(group.model.accuracy)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            These are controlled edits on real vectors with known pairings. The
            shift cases reuse the same features. Their two distance ranges are
            separated, so a {report.config.baseline_threshold_m} m rule can also
            solve them.
          </p>
        </section>
        <section>
          <h3>Where the model missed</h3>
          <p>
            Mixed edits · true class down the left · predictions across the top
          </p>
          <div className={styles.scroll}>
            <table aria-label="Confusion matrix for mixed edits">
              <thead>
                <tr>
                  <th>Actual</th>
                  {classes.map((name) => (
                    <th key={name}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {test.model.confusion_matrix.map((row, i) => (
                  <tr key={i}>
                    <th scope="row">{classes[i]}</th>
                    {row.map((value, j) => (
                      <td
                        key={j}
                        className={
                          i === j
                            ? styles.correct
                            : value
                              ? styles.miss
                              : undefined
                        }
                      >
                        {count(value)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Macro F1 {test.model.macro_f1.toFixed(4)}.{" "}
            {test.model.confusion_matrix[3][0]} modified features were
            classified as unchanged.
          </p>
        </section>
      </div>
      <p>
        In a separate replay, the model scored {percent(oracle.model.accuracy)}{" "}
        and the rule scored {percent(oracle.non_ml.accuracy)} on{" "}
        {oracle.model.sample_count} crosswalk candidates. The survey was
        reconstructed from event annotations. Field accuracy and raw sensor
        detection remain unmeasured.
      </p>
      <div className={styles.row}>
        <code>{report.model_version}</code>
        <span>{report.source_credit}</span>
      </div>
    </section>
  );
}
