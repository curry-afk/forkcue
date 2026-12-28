// Only visible text enters the selector. Ignore reasoning, media, system and developer input.
const roles = new Map(Object.entries({
  user: 'user', human: 'user', 用户: 'user', 我: 'user', 你说: 'user',
  assistant: 'assistant', agent: 'assistant', codex: 'assistant', chatgpt: 'assistant',
  助手: 'assistant', tool: 'tool', 工具: 'tool'
}));

function visibleText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(p => typeof p === 'string' ? p :
    ['input_text', 'output_text', 'text'].includes(p?.type) ? p.text : '')
    .filter(t => typeof t === 'string').join('\n');
}

function selectedBranch(conversation) {
  const seen = new Set(), items = [];
  let id = conversation.current_node;
  if (!id) throw Error('ChatGPT export needs current_node to identify one branch.');
  while (id) {
    if (seen.has(id) || !Object.hasOwn(conversation.mapping, id))
      throw Error('Incomplete or cyclic ChatGPT branch.');
    seen.add(id);
    const {message: m, parent} = conversation.mapping[id];
    if (m && !m.metadata?.is_visually_hidden_from_conversation &&
        (!m.recipient || m.recipient === 'all') &&
        ['text','multimodal_text'].includes(m.content?.content_type)) {
      items.push({role: m.author?.role, content: m.content.parts});
    }
    id = parent;
  }
  return items.reverse();
}

export function listChats(data) {
  return Array.isArray(data) && data[0]?.mapping ? data.map((x, i) => ({
    index: i, title: x.title || `Chat ${i + 1}`
  })) : [];
}

function plainText(input) {
  const items = [];
  // Lines with a role marker start a message. Ignore metadata roles too.
  for (const line of input.split(/\r?\n/)) {
    const m = line.match(/^\s*(user|human|assistant|agent|codex|chatgpt|tool|用户|我|你说|助手|工具|system|developer|reasoning)\s*[:：]\s*(.*)$/i);
    if (m) items.push({role: m[1], content: [m[2]]});
    else if (items.length) items.at(-1).content.push(line);
    else if (line.trim()) items.push({role: 'user', content: [line]});
  }
  return items;
}

export function parse(input, chat) {
  let data = input, format = 'messages';
  if (typeof input === 'string') {
    const raw = input.replace(/^\uFEFF/, '').trim();
    if (!raw) throw Error('No input / 还没有对话');
    if (/^[{\[]/.test(raw)) {
      try { data = JSON.parse(raw); }
      catch {
        data = raw.split(/\r?\n/).filter(x => x.trim()).map((line,i) => {
          try { return JSON.parse(line); }
          catch { throw Error(`Invalid JSON or JSONL at line ${i+1}. For plain text, prefix with User:`); }
        });
        format = 'jsonl';
      }
    } else { data = plainText(raw); format = 'text'; }
  }
  const chats = listChats(data);
  if (chats.length) {
    if (chats.length > 1 && chat === undefined) throw Error('Select one conversation with --chat INDEX.');
    data = data[chat ?? 0];
    if (!data) throw Error('Conversation index out of range.');
  }
  if (data?.mapping) { data = selectedBranch(data); format = 'chatgpt'; }
  if (Array.isArray(data?.messages)) data = data.messages;
  if (data?.thread?.turns) data = data.thread.turns;
  if (!Array.isArray(data)) data = [data];
  const out = [], fallback = [], usage = {};
  let hasRealMessages = false;
  function add(role, value, target = out) {
    role = roles.get(String(role).toLowerCase());
    const text = visibleText(value).trim();
    if (!role || !text) return;
    if (role === 'user' && /^<(?:environment_context|user_instructions|turn_aborted|permissions instructions|collaboration_mode|subagent_notification|system-reminder)\b/i.test(text)) return;
    target.push({role, text});
  }
  function item(p) {
    if (!p || typeof p !== 'object') return;
    switch (p.type) {
      case 'message':
        if (p.recipient && p.recipient!=='all') break;
        if (p.role === 'user' || p.role === 'assistant') hasRealMessages = true;
        add(p.role, p.content); break;
      case 'userMessage': add('user', p.content); break;
      case 'agentMessage': case 'agent_message': case 'plan':
        add('assistant', p.text); break;
      case 'function_call_output': case 'custom_tool_call_output': case 'functionCallOutput':
        add('tool', p.output); break;
      case 'command_execution': case 'commandExecution':
        add('tool', p.aggregated_output ?? p.aggregatedOutput); break;
      case 'file_change': case 'fileChange':
        for (const c of p.changes || []) if (c.path) add('tool', `File ${p.status ?? 'change'} ${c.path}`);
        break;
      case undefined: add(p.role, p.content ?? p.text); break;
    }
  }
  for (const row of data) {
    if (row?.type === 'event_msg') {
      const p = row.payload;
      if (p?.type === 'user_message') add('user', p.message, fallback);
      if (p?.type === 'agent_message') add('assistant', p.message, fallback);
      if (p?.type === 'token_count' && p.info?.last_token_usage) {
        usage.input = p.info.last_token_usage.input_tokens;
        usage.cached = p.info.last_token_usage.cached_input_tokens;
      }
    } else if (row?.type === 'response_item') item(row.payload);
    else if (row?.type === 'item.completed') item(row.item);
    else if (Array.isArray(row?.items)) row.items.forEach(item);
    else item(row);
  }
  // A normal Codex rollout has two representations of the same user and agent text.
  const messages = !hasRealMessages && fallback.length && !out.some(x=>x.role === 'user')
    ? fallback : out;
  if (!messages.length) throw Error('No supported messages / 没有可用的对话文本');
  return {messages, format, usage};
}

export function redact(text) {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\x1B\[[0-9;]*m/g, '')
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, '[REDACTED]')
    .replace(/(?:\b(?:sk-(?:proj-|svcacct-)?|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{10,}|AKIA[A-Z0-9]{16})\b/g, '[REDACTED]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9+_.~/-]+=*/gi, '$1 [REDACTED]')
    .replace(/(["']?\b(?:[a-z0-9_-]*[_-])?(?:api[_-]?key|access[_-]?token|token|secret|password|passwd|authorization)\b["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi, '$1[REDACTED]')
    .replace(/(https?:\/\/)[^\s/]+:[^\s/@]+@/gi, '$1[REDACTED]@')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '');
}
