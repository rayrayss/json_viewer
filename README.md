# Multi-turn Eval Viewer

This is a browser UI for reviewing multi-turn evaluation outputs. It is built for
benchmark runs that produce a `predictions.json` file with dialogue-level results
and a `summary.json` file with aggregate metrics.

The viewer is intentionally lightweight: the frontend is only `index.html`,
`styles.css`, and `app.js`. It must be served by a small backend that exposes the
JSON files through the API routes listed below.

## What It Shows

- Dialogue list grouped by task/database.
- Per-turn status: passed, failed, or skipped after an earlier failure.
- Question, reference plan, gold code, model code, model response, and error text.
- Prediction context such as schema, sampled DB values, raw predicted response,
  testcase prompts, testcase explanations, and eval prompts when present.
- Optional answer contract and agent-play trace details.
- Search and filters by status, turn id, database/task id, question, code, and errors.
- Optional English-to-Chinese translation for questions, plans, and model thoughts.

## Quick Start Standalone

From this directory, serve the viewer directly:

```bash
cd /Users/ray/MULTI_STEPQA/json_viewer
python3 server.py --host 127.0.0.1 --port 8765
```

Then open:

```text
http://127.0.0.1:8765
```

If `--predictions` and `--summary` are omitted, the server defaults to the
bundled sample files in `prediction/predictions.json` and
`prediction/summary.json`.

To point the viewer at another evaluation run:

```bash
python3 server.py \
  --predictions /path/to/predictions.json \
  --summary /path/to/summary.json \
  --host 127.0.0.1 \
  --port 8765
```

## Quick Start In The Original `multi_test` Project

If this viewer is used inside the original `multi_test` project, run the bundled
server from the project root:

```bash
cd /path/to/multi_test
python3 serve_eval_viewer.py \
  --predictions outputs/run/predictions.json \
  --summary outputs/run/summary.json \
  --host 127.0.0.1 \
  --port 8765
```

Then open:

```text
http://127.0.0.1:8765
```

For the table-agent converted output, point the server at that output directory:

```bash
python3 serve_eval_viewer.py \
  --predictions outputs/table_run/predictions.json \
  --summary outputs/table_run/summary.json
```

## Required Inputs

You need to generate two JSON files:

```text
predictions.json
summary.json
```

`predictions.json` is the main input. It is an array of dialogue/task objects.
Each object should contain metadata plus a `dialogue` array. Each turn in
`dialogue` is one evaluated step.

`summary.json` is optional for rendering details, but recommended because the
top summary bar reads its aggregate metrics from it. Missing summary fields fall
back to zero or to the number of prediction rows.

## `predictions.json` Shape

Minimal usable example:

```json
[
  {
    "task_id": "task_001",
    "db_id": "card_games",
    "turn_range": "1-3",
    "description": {
      "Business Scenario": "A business context for the multi-turn task.",
      "User Overall Goal": "The overall goal the user is trying to complete."
    },
    "evaluation": {
      "dialogue_status": "failed",
      "failed_turn_id": 2
    },
    "dialogue": [
      {
        "turn_id": 1,
        "question": "Show the top 5 players by score.",
        "plan": "Query player scores, sort descending, return five rows.",
        "sql_type": "SELECT",
        "sql": "SELECT player, score FROM scores ORDER BY score DESC LIMIT 5;",
        "predicted_sql": "SELECT player, score FROM scores ORDER BY score DESC LIMIT 5;",
        "predicted_response": "```sql\nSELECT player, score FROM scores ORDER BY score DESC LIMIT 5;\n```",
        "eval_status": "passed",
        "eval_error": "",
        "eval_prompt": "The prompt sent to the model for this turn."
      }
    ]
  }
]
```

Top-level fields used by the UI:

| Field | Required | Purpose |
| --- | --- | --- |
| `task_id` or `id` | Recommended | Display name in the left task list. |
| `db_id` | Recommended | Database or dataset id shown in the UI and included in search. |
| `turn_range` | Optional | Extra task metadata. |
| `description.Business Scenario` | Optional | Rendered in the detail panel and included in search/translation. |
| `description.User Overall Goal` | Optional | Rendered in the detail panel and included in search/translation. |
| `evaluation.dialogue_status` | Recommended | Dialogue status badge. Usually `passed` or `failed`. |
| `evaluation.failed_turn_id` | Optional | Shows which turn first failed. |
| `dialogue` | Required | Array of evaluated turns. |

Turn fields used by the UI:

| Field | Required | Purpose |
| --- | --- | --- |
| `turn_id` | Required | Turn number used in filters and labels. |
| `question` | Recommended | User question for the turn. |
| `plan` | Recommended | Reference plan shown as "standard plan". This is display-only. |
| `sql_type` | Optional | Small badge, such as `SELECT`, `INSERT`, `UPDATE`, or a task type. |
| `sql` | Recommended | Gold/reference code or SQL. |
| `predicted_sql` | Optional | Model SQL/code candidate. |
| `predicted_code` | Optional | Model code candidate. Takes precedence over `predicted_sql`. |
| `predicted_response` | Optional | Raw model response; used to extract the model-thought panel. |
| `eval_status` | Required | `passed`, `failed`, or `skipped_due_to_previous_failure`. |
| `eval_error` | Optional | Error text rendered in the detail panel and included in search. |
| `eval_prompt` | Optional | Prompt shown under the error details section. |
| `m_schema` | Optional | Schema/table context shown in the prediction-context panel. |
| `db_value_example` | Optional | Sample database values shown in the prediction-context panel. |
| `eval_select_gold_result` | Optional | Gold query result for SQL result comparison. |
| `eval_select_pred_result` | Optional | Model query result for SQL result comparison. |
| `testcase_code` or `eval_testcase_code` | Optional | Testcase code shown in details. |
| `testcase_prompt` | Optional | Testcase-generation prompt shown in details. |
| `testcase_explanation` | Optional | Testcase reasoning/explanation shown in details. |
| `answer_contract` | Optional | Structured expected-answer contract. See below. |
| `agent_play` | Optional | Agent execution trace and evaluator report. See below. |

## `summary.json` Shape

Minimal example:

```json
{
  "total_dialogues": 10,
  "fully_successful_dialogues": 7,
  "overall_success_rate": 0.7,
  "per_turn": [
    {
      "turn_id": 1,
      "available_dialogues": 10,
      "passed_dialogues": 9,
      "failed_dialogues": 1
    }
  ]
}
```

Fields used by the UI:

| Field | Required | Purpose |
| --- | --- | --- |
| `total_dialogues` | Recommended | Total task/dialogue count. |
| `fully_successful_dialogues` | Recommended | Count of dialogues that passed end-to-end. |
| `overall_success_rate` | Recommended | Success rate as a number from `0` to `1`. |
| `per_turn` | Optional | Extra metric data; not heavily used by the current UI. |

## Optional `answer_contract`

`answer_contract` is useful when a turn is evaluated by a structured expected
answer rather than only by SQL result equality.

Example:

```json
{
  "evaluation_mode": "value_match",
  "canonical_answer": {"row_count": 120},
  "answer_format": "JSON object",
  "llm_evaluation_mode": "disabled",
  "state_changed_by_gold": false
}
```

Common fields:

| Field | Purpose |
| --- | --- |
| `evaluation_mode` | Displayed as the contract mode. Common values: `value_match`, `state_compare`. |
| `canonical_answer` | Expected answer for `value_match`. |
| `state_targets` | Expected state/data changes for `state_compare`. |
| `answer_format` | Human-readable expected return format. |
| `llm_evaluation_mode` | Optional label for LLM-based evaluation behavior. |
| `state_changed_by_gold` | Boolean shown in the contract panel. |

## Optional `agent_play`

`agent_play` is useful when the model executed code/tools and the viewer should
show the trace.

Minimal example:

```json
{
  "passed": false,
  "score": 0,
  "turns_used": 3,
  "candidate_code": "def solve(tables):\n    return {}",
  "final_text": "The task failed.",
  "report": {
    "state_ok": false,
    "result_ok": false,
    "state_reason": "Output table was not created.",
    "result_reason": "Returned value did not match."
  },
  "model_requests": [
    {
      "turn": 1,
      "model": "deepseek-v4",
      "messages": [
        {"role": "user", "content": "Solve this task."}
      ]
    }
  ],
  "trace": [
    {
      "type": "tool_result",
      "tool_name": "python",
      "ok": false,
      "elapsed_seconds": 0.2,
      "code": "print('hello')",
      "stdout": "hello",
      "stderr": "",
      "files": []
    }
  ]
}
```

Important `agent_play` fields:

| Field | Purpose |
| --- | --- |
| `passed` | Adds an Agent passed/failed badge. |
| `score` | Shown in the agent metrics grid. |
| `turns_used` | Number of tool/model turns used. |
| `candidate_code` | Candidate code shown and copied by the copy button. |
| `final_text` | Final agent response. |
| `report.state_ok` | Whether state comparison passed. |
| `report.result_ok` | Whether return/result comparison passed. |
| `model_requests` | Full model input messages. |
| `trace` | Tool/model execution events. |

## Backend API Contract

The frontend calls these routes:

| Route | Method | Required | Response |
| --- | --- | --- | --- |
| `/api/data` | GET | Yes | The full `predictions.json` array. |
| `/api/summary` | GET | Yes | The `summary.json` object. |
| `/api/config` | GET | Yes | Viewer config object. |
| `/api/translate` | POST | Optional | `{ "zh": "...", "cached": true/false }`. |
| `/api/pretranslate` | GET | Optional | `{ "attempted": 10, "translated": 10, "errors": [] }`. |

Minimal `/api/config` response:

```json
{
  "predictions": "outputs/run/predictions.json",
  "summary": "outputs/run/summary.json",
  "translation_cache": "outputs/run/translations.zh.json",
  "deepseek_model": "deepseek-v4-flash",
  "deepseek_key_available": false
}
```

Translation is optional, but the current UI will call `/api/translate` when a
translatable text block is opened and `/api/pretranslate` when the pretranslate
button is clicked. If you do not want translation, keep those endpoints as
no-op stubs that return a JSON error or cached source text.

## Generating Inputs From An Evaluator

At the end of an evaluation run, write:

```text
outputs/run/predictions.json
outputs/run/summary.json
```

For each benchmark task:

1. Create one top-level object in `predictions.json`.
2. Put each evaluated conversation step into that object's `dialogue` array.
3. Set every turn's `eval_status`.
4. If a turn fails and later turns were not evaluated, set those later turns to
   `skipped_due_to_previous_failure`.
5. Store enough debug fields to make the failure inspectable: `eval_error`,
   `eval_prompt`, model code/SQL, gold code/SQL, and optional execution results.
6. Aggregate `summary.json` from the dialogue statuses.

The viewer does not read raw databases, spreadsheets, or benchmark files. It
only renders the two generated JSON outputs and any trace information embedded
inside them.

## Common Pitfalls

- Opening `index.html` directly from the filesystem will not work because the UI
  fetches `/api/data`, `/api/summary`, and `/api/config`.
- `plan` is displayed as reference/standard-plan text. It does not prove the
  evaluated model saw that plan unless your evaluator also included it in
  `eval_prompt`.
- Use `predicted_code` for Python/table-agent tasks and `predicted_sql` for SQL
  tasks. If both exist, `predicted_code` is displayed as the main model answer.
- Keep `eval_status` values consistent. The built-in filters expect `passed`,
  `failed`, or `skipped_due_to_previous_failure`.
- Large traces are allowed, but very large `predictions.json` files can make the
  browser slow because the full file is loaded at startup.
