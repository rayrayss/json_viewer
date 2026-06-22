const state = {
  predictions: [],
  summary: {},
  config: {},
  rows: [],
  groups: [],
  filtered: [],
  filteredGroups: [],
  selectedKey: null,
  expandedDialogueIndex: null,
  translations: new Map(),
};

const el = {
  sourceLine: document.getElementById("sourceLine"),
  summaryStats: document.getElementById("summaryStats"),
  searchInput: document.getElementById("searchInput"),
  statusFilter: document.getElementById("statusFilter"),
  turnFilter: document.getElementById("turnFilter"),
  pretranslateBtn: document.getElementById("pretranslateBtn"),
  listMeta: document.getElementById("listMeta"),
  turnList: document.getElementById("turnList"),
  detail: document.getElementById("detail"),
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function statusLabel(status) {
  if (status === "passed") return "通过";
  if (status === "failed") return "失败";
  if (status === "skipped_due_to_previous_failure") return "跳过";
  if (!status) return "未知";
  return status;
}

function shortText(value, max = 150) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

function searchText(value) {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function pickArray(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return [];
  for (const key of ["predictions", "results", "data", "items", "tasks", "dialogues"]) {
    if (Array.isArray(value[key])) return value[key];
  }
  return [];
}

function getTurns(dialogue) {
  for (const key of ["dialogue", "turns", "steps", "predictions"]) {
    if (Array.isArray(dialogue?.[key])) return dialogue[key];
  }
  return [dialogue];
}

function statusOf(turn, dialogue) {
  return (
    turn?.eval_status ||
    turn?.status ||
    turn?.testcase_status ||
    dialogue?.evaluation?.dialogue_status ||
    dialogue?.dialogue_status ||
    "unknown"
  );
}

function normalizePredictions(payload) {
  return pickArray(payload).map((dialogue, index) => {
    const turns = getTurns(dialogue).map((turn, turnIndex) => {
      const merged = { ...turn };
      if (merged.turn_id === undefined) merged.turn_id = turnIndex + 1;
      if (merged.question === undefined) merged.question = dialogue.question || dialogue.instruction || dialogue.prompt;
      if (merged.plan === undefined) merged.plan = dialogue.plan;
      if (merged.sql === undefined) merged.sql = dialogue.sql || dialogue.gold_sql || dialogue.gold_code || dialogue.reference_code;
      if (merged.predicted_sql === undefined) merged.predicted_sql = dialogue.predicted_sql || dialogue.prediction || dialogue.predicted_answer;
      if (merged.predicted_code === undefined) merged.predicted_code = dialogue.predicted_code;
      if (merged.predicted_response === undefined) merged.predicted_response = dialogue.predicted_response || dialogue.response || dialogue.raw_response;
      if (merged.eval_error === undefined) merged.eval_error = dialogue.eval_error || dialogue.error;
      if (merged.eval_status === undefined) merged.eval_status = statusOf(merged, dialogue);
      if (merged.sql_type === undefined) merged.sql_type = dialogue.sql_type || dialogue.operator_type;
      if (merged.m_schema === undefined) merged.m_schema = dialogue.m_schema;
      if (merged.db_value_example === undefined) merged.db_value_example = dialogue.db_value_example;
      return merged;
    });
    return {
      ...dialogue,
      task_id: dialogue.task_id || dialogue.id || dialogue.sample_id || `#${String(index + 1).padStart(3, "0")}`,
      db_id: dialogue.db_id || dialogue.dataset_id || dialogue.database_id || dialogue.task_id || `dialogue-${index + 1}`,
      dialogue: turns,
      evaluation: dialogue.evaluation || {
        dialogue_status: dialogue.dialogue_status || (turns.every((turn) => statusOf(turn, dialogue) === "passed") ? "passed" : "failed"),
        failed_turn_id: turns.find((turn) => statusOf(turn, dialogue) === "failed")?.turn_id,
      },
    };
  });
}

function makeRows(predictions) {
  return predictions.flatMap((dialogue, dialogueIndex) => {
    const turns = Array.isArray(dialogue.dialogue) ? dialogue.dialogue : [];
    const dbId = dialogue.db_id || `dialogue-${dialogueIndex + 1}`;
    const taskId = dialogue.task_id || dialogue.id || `#${String(dialogueIndex + 1).padStart(3, "0")} ${dbId}`;
    return turns.map((turn, turnIndex) => ({
      key: `${dialogueIndex}:${turnIndex}`,
      dialogueIndex,
      turnIndex,
      dbId,
      taskId,
      turnRange: dialogue.turn_range || "",
      dialogueStatus: dialogue.evaluation?.dialogue_status || "",
      failedTurnId: dialogue.evaluation?.failed_turn_id,
      description: dialogue.description || {},
      sourceDialogue: dialogue,
      turn,
    }));
  });
}

function makeGroups(predictions, rows) {
  return predictions.map((dialogue, dialogueIndex) => {
    const groupRows = rows.filter((row) => row.dialogueIndex === dialogueIndex);
    const dbId = dialogue.db_id || `dialogue-${dialogueIndex + 1}`;
    const taskId = dialogue.task_id || dialogue.id || `#${String(dialogueIndex + 1).padStart(3, "0")} ${dbId}`;
    return {
      dialogueIndex,
      dbId,
      taskId,
      rows: groupRows,
      dialogueStatus: dialogue.evaluation?.dialogue_status || "",
      failedTurnId: dialogue.evaluation?.failed_turn_id,
    };
  });
}

function renderSummary() {
  const summary = state.summary || {};
  const total = summary.total_dialogues ?? state.predictions.length;
  const ok = summary.fully_successful_dialogues ?? 0;
  const rate = summary.overall_success_rate ?? 0;
  const failedTurns = state.rows.filter((row) => row.turn.eval_status === "failed").length;
  const skippedTurns = state.rows.filter((row) => row.turn.eval_status === "skipped_due_to_previous_failure").length;
  el.summaryStats.innerHTML = [
    `dialogues ${total}`,
    `fully ok ${ok}`,
    `rate ${(Number(rate) * 100).toFixed(1)}%`,
    `failed turns ${failedTurns}`,
    `skipped ${skippedTurns}`,
  ]
    .map((item) => `<span class="stat">${escapeHtml(item)}</span>`)
    .join("");
  const model = state.config.deepseek_model ? ` · DeepSeek ${state.config.deepseek_model}` : "";
  el.sourceLine.textContent = `${state.config.predictions || "predictions.json"}${model}`;
}

function renderTurnOptions() {
  const turnIds = [...new Set(state.rows.map((row) => row.turn.turn_id).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
  el.turnFilter.innerHTML = '<option value="all">全部轮次</option>' + turnIds.map((id) => `<option value="${id}">Turn ${id}</option>`).join("");
}

function applyFilters() {
  const q = el.searchInput.value.trim().toLowerCase();
  const status = el.statusFilter.value;
  const turn = el.turnFilter.value;
  state.filtered = state.rows.filter((row) => {
    const t = row.turn;
    if (status !== "all" && t.eval_status !== status) return false;
    if (turn !== "all" && String(t.turn_id) !== turn) return false;
    if (!q) return true;
    const haystack = [
      row.dbId,
      row.taskId,
      t.question,
      t.plan,
      t.sql,
      t.predicted_sql,
      t.predicted_code,
      t.predicted_response,
      t.eval_error,
      t.eval_prompt,
      t.m_schema,
      t.db_value_example,
      t.testcase_prompt,
      t.testcase_explanation,
      t.testcase_code,
      t.eval_testcase_code,
      t.answer_contract?.evaluation_mode,
      t.answer_contract?.canonical_answer,
      t.answer_contract?.answer_format,
      t.agent_play?.passed,
      t.agent_play?.report?.state_reason,
      t.agent_play?.report?.result_reason,
      row.description["Business Scenario"],
      row.description["User Overall Goal"],
    ]
      .map(searchText)
      .join("\n")
      .toLowerCase();
    return haystack.includes(q);
  });
  const rowsByDialogue = new Map();
  for (const row of state.filtered) {
    if (!rowsByDialogue.has(row.dialogueIndex)) rowsByDialogue.set(row.dialogueIndex, []);
    rowsByDialogue.get(row.dialogueIndex).push(row);
  }
  state.filteredGroups = state.groups
    .filter((group) => rowsByDialogue.has(group.dialogueIndex))
    .map((group) => ({ ...group, matchingRows: rowsByDialogue.get(group.dialogueIndex) }));
  renderList();
}

function renderList() {
  el.listMeta.textContent = `${state.filteredGroups.length} / ${state.groups.length} tasks · ${state.filtered.length} / ${state.rows.length} turns`;
  if (!state.filteredGroups.length) {
    el.turnList.innerHTML = '<div class="empty">没有匹配项。</div>';
    return;
  }
  el.turnList.innerHTML = state.filteredGroups
    .map((group) => {
      const isExpanded = group.dialogueIndex === state.expandedDialogueIndex || group.rows.some((row) => row.key === state.selectedKey);
      const status = group.dialogueStatus || "unknown";
      const failText = group.failedTurnId ? `失败 T${group.failedTurnId}` : statusLabel(status);
      const turnButtons = isExpanded
        ? `<div class="turnChildren">
            ${group.rows
              .map((row) => {
                const rowStatus = row.turn.eval_status || "unknown";
                return `
                  <button class="turnChild ${row.key === state.selectedKey ? "active" : ""}" data-key="${escapeHtml(row.key)}">
                    <span class="badge">T${escapeHtml(row.turn.turn_id)}</span>
                    <span class="badge status-${escapeHtml(rowStatus)}">${escapeHtml(statusLabel(rowStatus))}</span>
                    ${agentBadge(row.turn)}
                    <span class="badge">${escapeHtml(row.turn.sql_type || "")}</span>
                  </button>
                `;
              })
              .join("")}
          </div>`
        : "";
      return `
        <div class="taskGroup">
          <button class="dialogueItem ${isExpanded ? "expanded" : ""}" data-dialogue-index="${escapeHtml(group.dialogueIndex)}">
            <span class="expandIcon">${isExpanded ? "▾" : "▸"}</span>
            <span class="db">${escapeHtml(group.taskId)}</span>
            <span class="badge status-${escapeHtml(status)}">${escapeHtml(failText)}</span>
            <span class="badge">${escapeHtml(group.rows.length)} turns</span>
          </button>
          ${turnButtons}
        </div>
      `;
    })
    .join("");
}

function selectRow(row) {
  if (!row) return;
  state.selectedKey = row.key;
  state.expandedDialogueIndex = row.dialogueIndex;
  renderList();
  renderDetail(row);
}

function selectFirstVisibleTurn(dialogueIndex) {
  const group = state.filteredGroups.find((candidate) => candidate.dialogueIndex === dialogueIndex);
  selectRow(group?.matchingRows?.[0] || group?.rows?.[0]);
}

function extractModelThought(response, predictedSql) {
  let text = String(response || "");
  text = text.replace(/```sql[\s\S]*?```/gi, "");
  text = text.replace(/```python[\s\S]*?```/gi, "");
  text = text.replace(/```text\s*([\s\S]*?)```/gi, "$1");
  if (predictedSql) text = text.replace(String(predictedSql), "");
  return text.trim();
}

function codeSection(title, code, extra = "") {
  return `
    <section class="section ${extra}">
      <div class="sectionHead"><h3>${escapeHtml(title)}</h3></div>
      <pre>${escapeHtml(code || "无")}</pre>
    </section>
  `;
}

function textSection(title, text, options = {}) {
  const label = options.label || title;
  const translatable = options.translatable ? "clickable" : "";
  const hint = options.translatable ? '<span class="hint">默认显示中文，点击正文收起/展开</span>' : "";
  const sourceText = String(text || "无");
  return `
    <section class="section ${options.full ? "full" : ""}">
      <div class="sectionHead">
        <h3>${escapeHtml(title)}</h3>
        ${hint}
      </div>
      <div class="textBlock ${translatable}" data-translate-label="${escapeHtml(label)}" data-source-text="${escapeHtml(sourceText)}">${escapeHtml(sourceText)}</div>
    </section>
  `;
}

function resultDetails(turn) {
  const parts = [];
  if (turn.eval_select_gold_result) {
    parts.push(`<details><summary>标准查询结果</summary><pre>${escapeHtml(turn.eval_select_gold_result)}</pre></details>`);
  }
  if (turn.eval_select_pred_result) {
    parts.push(`<details><summary>模型查询结果</summary><pre>${escapeHtml(turn.eval_select_pred_result)}</pre></details>`);
  }
  if (turn.testcase_code || turn.eval_testcase_code) {
    parts.push(`<details><summary>Testcase Code</summary><pre>${escapeHtml(turn.eval_testcase_code || turn.testcase_code)}</pre></details>`);
  }
  if (turn.testcase_explanation) {
    parts.push(`<details open><summary>Testcase Explanation</summary><pre>${escapeHtml(turn.testcase_explanation)}</pre></details>`);
  }
  if (turn.testcase_prompt) {
    parts.push(`<details><summary>Testcase Prompt</summary><pre>${escapeHtml(turn.testcase_prompt)}</pre></details>`);
  }
  if (turn.eval_prompt) {
    parts.push(`<details><summary>Eval Prompt</summary><pre>${escapeHtml(turn.eval_prompt)}</pre></details>`);
  }
  if (turn.predicted_response) {
    parts.push(`<details><summary>Raw Predicted Response</summary><pre>${escapeHtml(turn.predicted_response)}</pre></details>`);
  }
  return parts.join("");
}

function agentBadge(turn) {
  const agent = turn.agent_play;
  if (!agent) return "";
  const status = agent.passed ? "passed" : "failed";
  const label = agent.passed ? "Agent 通过" : "Agent 失败";
  return `<span class="badge status-${status}">${escapeHtml(label)}</span>`;
}

function formatJson(value) {
  if (value === undefined || value === null || value === "") return "无";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function answerContractSection(turn) {
  const contract = turn.answer_contract || {};
  const agent = turn.agent_play || {};
  if (!turn.answer_contract && (agent.gold_answer === undefined || agent.gold_answer === null || agent.gold_answer === "")) return "";
  const mode = contract.evaluation_mode || "unknown";
  const modeLabel = mode === "value_match" ? "唯一答案" : mode === "state_compare" ? "状态对比" : mode;
  const target = mode === "value_match" ? contract.canonical_answer : contract.state_targets;
  const goldAnswerHtml =
    agent.gold_answer !== undefined && agent.gold_answer !== null && agent.gold_answer !== ""
      ? `
        <details open>
          <summary>${escapeHtml(agent.gold_answer_label || "标准答案")}</summary>
          <pre>${escapeHtml(formatJson(agent.gold_answer))}</pre>
          ${agent.gold_answer_source ? `<div class="textBlock pathText">${escapeHtml(agent.gold_answer_source)}</div>` : ""}
        </details>
      `
      : "";
  return `
    <section class="section full answerContractPanel">
      <div class="sectionHead">
        <h3>Answer Contract</h3>
        <span class="badge">${escapeHtml(modeLabel)}</span>
      </div>
      <div class="agentGrid">
        <div class="agentMetric">
          <span>Mode</span>
          <strong>${escapeHtml(mode)}</strong>
        </div>
        <div class="agentMetric">
          <span>LLM Mode</span>
          <strong>${escapeHtml(contract.llm_evaluation_mode || "无")}</strong>
        </div>
        <div class="agentMetric">
          <span>State Changed</span>
          <strong>${escapeHtml(contract.state_changed_by_gold === undefined ? "无" : contract.state_changed_by_gold ? "是" : "否")}</strong>
        </div>
        <div class="agentMetric">
          <span>Format</span>
          <strong>${escapeHtml(contract.answer_format || "无")}</strong>
        </div>
      </div>
      <details open>
        <summary>${mode === "value_match" ? "标准答案" : "状态目标"}</summary>
        <pre>${escapeHtml(formatJson(target))}</pre>
      </details>
      ${goldAnswerHtml}
      <details>
        <summary>完整契约</summary>
        <pre>${escapeHtml(formatJson(contract))}</pre>
      </details>
    </section>
  `;
}

function contextSection(row, turn) {
  const schema = turn.m_schema || row.sourceDialogue?.m_schema || "";
  const sampleValues = turn.db_value_example || row.sourceDialogue?.db_value_example || "";
  const parts = [];
  if (schema) {
    parts.push(`<details><summary>Schema / Table Context</summary><pre>${escapeHtml(schema)}</pre></details>`);
  }
  if (sampleValues) {
    parts.push(`<details><summary>DB Value Examples</summary><pre>${escapeHtml(sampleValues)}</pre></details>`);
  }
  if (!parts.length) return "";
  return `
    <section class="section full">
      <div class="sectionHead"><h3>Prediction Context</h3></div>
      ${parts.join("")}
    </section>
  `;
}

function agentPlaySection(turn) {
  const agent = turn.agent_play;
  if (!agent) {
    return `
      <section class="section full">
        <div class="sectionHead"><h3>Agent Play 评测</h3></div>
        <div class="textBlock">无</div>
      </section>
    `;
  }
  const report = agent.report || {};
  const passed = agent.passed ? "通过" : "失败";
  const statusClass = agent.passed ? "status-passed" : "status-failed";
  return `
    <section class="section full agentPanel">
      <div class="sectionHead">
        <h3>Agent Play 评测</h3>
        <span class="badge ${statusClass}">${escapeHtml(passed)}</span>
      </div>
      <div class="agentGrid">
        <div class="agentMetric">
          <span>Score</span>
          <strong>${escapeHtml(agent.score ?? "无")}</strong>
        </div>
        <div class="agentMetric">
          <span>Tool Turns</span>
          <strong>${escapeHtml(agent.turns_used ?? "无")}</strong>
        </div>
        <div class="agentMetric">
          <span>State</span>
          <strong class="${report.state_ok ? "okText" : "badText"}">${escapeHtml(report.state_ok === undefined ? "无" : report.state_ok ? "一致" : "不一致")}</strong>
        </div>
        <div class="agentMetric">
          <span>Return</span>
          <strong class="${report.result_ok ? "okText" : "badText"}">${escapeHtml(report.result_ok === undefined ? "无" : report.result_ok ? "一致" : "不一致")}</strong>
        </div>
      </div>
      <details open>
        <summary>评测报告</summary>
        <pre>${escapeHtml(formatJson(report))}</pre>
      </details>
      <details>
        <summary>Agent 候选代码</summary>
        <pre>${escapeHtml(agent.candidate_code || "无")}</pre>
      </details>
      ${modelInputSection(agent)}
      ${agentTraceSection(agent)}
      <details>
        <summary>Agent 最终回复</summary>
        <pre>${escapeHtml(agent.final_text || "无")}</pre>
      </details>
      <details>
        <summary>Evaluator stdout / stderr</summary>
        <pre>${escapeHtml([agent.eval_stdout || "", agent.eval_stderr || ""].filter(Boolean).join("\\n\\n--- stderr ---\\n") || "无")}</pre>
      </details>
      <div class="textBlock pathText">${escapeHtml(agent.candidate_code_path || "")}</div>
    </section>
  `;
}

function modelInputSection(agent) {
  const requests = Array.isArray(agent.model_requests) ? agent.model_requests : [];
  if (!requests.length) {
    return `
      <details>
        <summary>模型输入 Prompt / Messages</summary>
        <div class="textBlock">无</div>
      </details>
    `;
  }
  const items = requests
    .map((request, index) => {
      const messages = Array.isArray(request.messages) ? request.messages : [];
      const messageHtml = messages
        .map(
          (message, messageIndex) => `
            <div class="traceItem">
              <div class="traceHead">
                <span class="badge">message #${messageIndex + 1}</span>
                <strong>${escapeHtml(message.role || "unknown")}</strong>
              </div>
              <pre>${escapeHtml(message.content || "")}</pre>
            </div>
          `,
        )
        .join("");
      return `
        <details class="traceNested">
          <summary>Request #${index + 1} · turn ${escapeHtml(request.turn ?? "")} · ${escapeHtml(request.model || "")}</summary>
          <div class="traceList">${messageHtml || '<div class="textBlock">无 messages</div>'}</div>
        </details>
      `;
    })
    .join("");
  return `
    <details>
      <summary>模型输入 Prompt / Messages (${requests.length} requests)</summary>
      ${items}
    </details>
  `;
}

function agentTraceSection(agent) {
  const trace = Array.isArray(agent.trace) ? agent.trace : [];
  if (!trace.length) {
    return `
      <details>
        <summary>完整解题过程</summary>
        <div class="textBlock">无</div>
      </details>
    `;
  }
  const items = trace
    .map((event, index) => {
      if (event.type === "model_response") {
        const tools = (event.tool_calls || [])
          .map((call) => {
            const args = call.arguments || {};
            const code = args.code || args.command || args._raw || "";
            return `
              <details class="traceNested">
                <summary>计划调用工具：${escapeHtml(call.name || "tool")}</summary>
                <pre>${escapeHtml(code || formatJson(args))}</pre>
              </details>
            `;
          })
          .join("");
        return `
          <div class="traceItem">
            <div class="traceHead">
              <span class="badge">#${index + 1}</span>
              <strong>模型思考 / 回复</strong>
              <span class="badge">turn ${escapeHtml(event.turn ?? "")}</span>
            </div>
            ${event.reasoning_content ? `<div class="traceText">${escapeHtml(event.reasoning_content)}</div>` : ""}
            ${event.content ? `<div class="traceText">${escapeHtml(event.content)}</div>` : ""}
            ${tools}
          </div>
        `;
      }
      return `
        <div class="traceItem">
          <div class="traceHead">
            <span class="badge">#${index + 1}</span>
            <strong>工具执行：${escapeHtml(event.tool_name || "execute")}</strong>
            <span class="badge ${event.ok ? "status-passed" : "status-failed"}">${escapeHtml(event.ok ? "ok" : "failed")}</span>
            <span class="badge">${escapeHtml(event.elapsed_seconds ?? "")}s</span>
          </div>
          <details open class="traceNested">
            <summary>执行代码</summary>
            <pre>${escapeHtml(event.code || "无")}</pre>
          </details>
          <details class="traceNested">
            <summary>stdout</summary>
            <pre>${escapeHtml(event.stdout || "无")}</pre>
          </details>
          <details class="traceNested">
            <summary>stderr</summary>
            <pre>${escapeHtml(event.stderr || "无")}</pre>
          </details>
          <details class="traceNested">
            <summary>文件列表</summary>
            <pre>${escapeHtml((event.files || []).join("\\n") || "无")}</pre>
          </details>
        </div>
      `;
    })
    .join("");
  return `
    <details>
      <summary>完整解题过程 (${trace.length} events)</summary>
      <div class="traceList">${items}</div>
    </details>
  `;
}

function renderDetail(row) {
  if (!row) {
    el.detail.innerHTML = '<div class="empty">选择左侧一条样本开始看错误。</div>';
    return;
  }
  const turn = row.turn;
  const status = turn.eval_status || "unknown";
  const predictedCode = turn.predicted_code || turn.agent_play?.candidate_code || turn.predicted_sql || "";
  const maxTurnsReached = String(turn.predicted_response || turn.agent_play?.final_text || "").includes("max tool turns reached");
  const predictedCodeTitle = maxTurnsReached
    ? "Workspace Artifact Candidate Code"
    : "模型答案 Predicted Code";
  const modelThought = extractModelThought(turn.predicted_response, turn.predicted_sql);
  const scenario = row.description["Business Scenario"] || "";
  const goal = row.description["User Overall Goal"] || "";
  el.detail.innerHTML = `
    <div class="detailHeader">
      <div>
        <h2>${escapeHtml(row.dbId)} · Turn ${escapeHtml(turn.turn_id)}</h2>
        <div class="metaRow">
          <span class="badge status-${escapeHtml(status)}">${escapeHtml(statusLabel(status))}</span>
          <span class="badge">${escapeHtml(turn.sql_type || "SQL")}</span>
          <span class="badge">dialogue ${escapeHtml(statusLabel(row.dialogueStatus))}</span>
          ${row.failedTurnId ? `<span class="badge">failed T${escapeHtml(row.failedTurnId)}</span>` : ""}
        </div>
      </div>
      <button class="smallButton" type="button" id="copyModelSqlBtn">复制模型代码</button>
    </div>

    <div class="grid">
      ${textSection("问题 Question", turn.question, { translatable: true, label: `${row.dbId} turn ${turn.turn_id} question` })}
      ${textSection("标准思路 Plan", turn.plan, { translatable: true, label: `${row.dbId} turn ${turn.turn_id} plan` })}
      ${answerContractSection(turn)}
      ${textSection("模型想法", modelThought || turn.predicted_response || "", {
        full: true,
        translatable: true,
        label: `${row.dbId} turn ${turn.turn_id} model_thought`,
      })}
      ${codeSection("标准答案 Gold Code", turn.sql)}
      ${codeSection(predictedCodeTitle, predictedCode)}
      ${contextSection(row, turn)}
      ${agentPlaySection(turn)}
      <section class="section full">
        <div class="sectionHead"><h3>错误信息</h3></div>
        <div class="textBlock errorText">${escapeHtml(turn.eval_error || "无")}</div>
        ${resultDetails(turn)}
      </section>
      ${textSection("场景/总目标", [scenario, goal].filter(Boolean).join("\n\n"), {
        full: true,
        translatable: true,
        label: `${row.dbId} scenario_goal`,
      })}
    </div>
  `;
  showDefaultTranslations();
}

async function translateBlock(block, options = {}) {
  const text = (block.dataset.sourceText || block.textContent).trim();
  if (!text || text === "无") return;
  const label = block.dataset.translateLabel || "text";
  const key = `${label}\n${text}`;
  const existing = block.querySelector(".zhText");
  if (existing) {
    if (!options.forceShow) existing.remove();
    return;
  }
  if (state.translations.has(key)) {
    if (!block.isConnected) return;
    block.insertAdjacentHTML("afterbegin", `<div class="zhText">${escapeHtml(state.translations.get(key))}</div>`);
    return;
  }
  if (!block.isConnected) return;
  block.insertAdjacentHTML("afterbegin", '<div class="zhText">翻译中...</div>');
  try {
    const resp = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, label }),
    });
    const data = await resp.json();
    if (!resp.ok || data.error) throw new Error(data.error || `HTTP ${resp.status}`);
    state.translations.set(key, data.zh);
    if (!block.isConnected) return;
    block.querySelector(".zhText").textContent = data.zh;
  } catch (err) {
    if (!block.isConnected) return;
    block.querySelector(".zhText").textContent = `翻译失败：${err.message}`;
  }
}

function showDefaultTranslations() {
  if (!state.config.translation_enabled) return;
  for (const block of el.detail.querySelectorAll(".textBlock.clickable")) {
    translateBlock(block, { forceShow: true });
  }
}

async function pretranslateAll() {
  el.pretranslateBtn.disabled = true;
  el.pretranslateBtn.textContent = "翻译中...";
  try {
    const resp = await fetch("/api/pretranslate");
    const data = await resp.json();
    if (!resp.ok || data.errors?.length) {
      const msg = data.errors?.[0]?.error || `HTTP ${resp.status}`;
      throw new Error(msg);
    }
    el.pretranslateBtn.textContent = `已缓存 ${data.translated}`;
  } catch (err) {
    el.pretranslateBtn.textContent = "预翻译失败";
    alert(err.message);
  } finally {
    setTimeout(() => {
      el.pretranslateBtn.disabled = false;
      el.pretranslateBtn.textContent = "预翻译题目/Plan/想法";
    }, 1800);
  }
}

function bindEvents() {
  el.searchInput.addEventListener("input", applyFilters);
  el.statusFilter.addEventListener("change", applyFilters);
  el.turnFilter.addEventListener("change", applyFilters);
  el.pretranslateBtn.addEventListener("click", pretranslateAll);
  el.turnList.addEventListener("click", (event) => {
    const turn = event.target.closest(".turnChild");
    if (turn) {
      selectRow(state.rows.find((candidate) => candidate.key === turn.dataset.key));
      return;
    }
    const dialogue = event.target.closest(".dialogueItem");
    if (!dialogue) return;
    const dialogueIndex = Number(dialogue.dataset.dialogueIndex);
    const wasExpanded = state.expandedDialogueIndex === dialogueIndex;
    state.expandedDialogueIndex = wasExpanded ? null : dialogueIndex;
    renderList();
    if (!wasExpanded) selectFirstVisibleTurn(dialogueIndex);
  });
  el.detail.addEventListener("click", (event) => {
    const copyButton = event.target.closest("#copyModelSqlBtn");
    if (copyButton) {
      const row = state.rows.find((candidate) => candidate.key === state.selectedKey);
      const predictedCode = row?.turn?.predicted_code || row?.turn?.agent_play?.candidate_code || row?.turn?.predicted_sql || "";
      navigator.clipboard?.writeText(predictedCode);
      copyButton.textContent = "已复制";
      setTimeout(() => (copyButton.textContent = "复制模型代码"), 900);
      return;
    }
    const block = event.target.closest(".textBlock.clickable");
    if (block) translateBlock(block);
  });
}

async function init() {
  bindEvents();
  const [predictions, summary, config] = await Promise.all([
    fetch("/api/data").then((r) => r.json()),
    fetch("/api/summary").then((r) => r.json()),
    fetch("/api/config").then((r) => r.json()),
  ]);
  state.predictions = normalizePredictions(predictions);
  state.summary = summary;
  state.config = config;
  if (!state.config.translation_enabled) {
    el.pretranslateBtn.disabled = true;
    el.pretranslateBtn.textContent = "翻译未启用";
  }
  state.rows = makeRows(state.predictions);
  state.groups = makeGroups(state.predictions, state.rows);
  renderSummary();
  renderTurnOptions();
  applyFilters();
  const firstFailed = state.rows.find((row) => row.turn.eval_status === "failed") || state.rows[0];
  if (firstFailed) {
    selectRow(firstFailed);
  }
}

init().catch((err) => {
  el.detail.innerHTML = `<div class="empty">加载失败：${escapeHtml(err.message)}</div>`;
});
