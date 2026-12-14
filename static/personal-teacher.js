(() => {
  'use strict';

  const endpoint = 'https://openrouter.ai/api/v1/chat/completions';
  const model = 'google/gemini-3.1-flash-lite';
  const cancelled = signal => {
    if (signal?.aborted) throw new DOMException('已取消讲解。', 'AbortError');
  };

  async function ask({key, question, board, toPlay, signal} = {}) {
    cancelled(signal);
    if (typeof key !== 'string' || !/^[\x21-\x7e]{1,512}$/.test(key)) {
      throw new TypeError('请为本次提问填写有效的 OpenRouter API Key。');
    }
    if (typeof question !== 'string' || !question.trim() || question.length > 4000) {
      throw new TypeError('请输入 1 至 4000 个字符的问题。');
    }
    if (!Array.isArray(board) || ![9, 19].includes(board.length) || ![1, 2].includes(toPlay)) {
      throw new TypeError('请提供 9 路或 19 路棋盘及当前执棋方（1 黑、2 白）。');
    }
    const size = board.length;
    const position = Array.from(board, row => {
      if (!Array.isArray(row) || row.length !== size) throw new TypeError('棋盘行列必须一致。');
      return Array.from(row, cell => {
        if (![0, 1, 2].includes(cell)) throw new TypeError('棋盘只能包含 0（空）、1（黑）、2（白）。');
        return cell;
      });
    });
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${key}`},
        body: JSON.stringify({
          model,
          stream: false,
          max_tokens: 1024,
          provider: {data_collection: 'deny'},
          messages: [
            {role: 'system', content: '你是围棋讲解老师。用简洁中文纯文本回答，不输出 HTML 或 Markdown。用户消息为 JSON：question 是问题，board 是从上到下、从左到右的棋盘，0 空、1 黑、2 白，toPlay 是当前执棋方。不确定的棋形判断请明确说明，不冒充规则裁判。'},
            {role: 'user', content: JSON.stringify({question: question.trim(), board: position, toPlay})}
          ]
        }),
        signal
      });
    } catch {
      cancelled(signal);
      throw new Error('无法直连 OpenRouter，请检查网络或浏览器跨域限制。');
    }
    cancelled(signal);
    if (!response.ok) {
      if ([401, 403].includes(response.status)) throw new Error('OpenRouter 密钥无效或没有访问权限。');
      if (response.status === 402) throw new Error('OpenRouter 余额不足。');
      if (response.status === 429) throw new Error('OpenRouter 请求过于频繁，请稍后再试。');
      throw new Error(`OpenRouter 请求失败（HTTP ${response.status}）。`);
    }
    let result;
    try {
      result = await response.json();
    } catch {
      cancelled(signal);
      throw new Error('OpenRouter 返回了无法读取的讲解。');
    }
    cancelled(signal);
    const choice = result?.choices?.[0];
    if (result?.error || choice?.error || choice?.finish_reason === 'error') {
      throw new Error('OpenRouter 未能完成本次讲解，请稍后再试。');
    }
    const text = choice?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error('OpenRouter 没有返回文字讲解。');
    return text.trim();
  }

  globalThis.PersonalTeacher = Object.freeze({ask, provider: 'OpenRouter', model});
})();
