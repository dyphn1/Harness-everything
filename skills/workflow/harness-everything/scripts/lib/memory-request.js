'use strict';
// Does this message ask to keep a lesson for later sessions? Answers 'ask', 'refuse' or null.
// A write needs a request of the user, so a refusal, a quotation or a question about the words is none.

const EN = String.raw`(?:persist|sav(?:e|ing)|record(?:ing)?|remember(?:ing)?)\b.{0,40}\b(?:lessons?|memor(?:y|ies)|rules?|insights?)\b|(?:run|use|invoke|execute)\s+(?:the\s+)?experience-review\b`;
const ZH = '(?:記住|記下|保存|存下|持久化|記錄).{0,20}(?:教訓|記憶|規則|經驗)|(?:教訓|規則|經驗).{0,12}(?:記住|記下|記起來|保存|存下|存起來|記錄|寫進記憶|存成|記成)|(?:執行|使用).{0,8}自我進化';
const ASK = new RegExp(String.raw`^\s*experience-review\b|\b(?:${EN})|${ZH}`, 'i');
const REFUSE = new RegExp(String.raw`\b(?:do not|don['’]t|did(?: not|n['’]t)|never|without|no need|not|won['’]t|shouldn['’]t|stop|cancel|forget)\b[^.;!?\n]{0,40}?\b(?:${EN})|(?:不要|不用|不需要|不必|不想|不希望|不打算|無需|無須|別|勿|取消|停止)[^，。；！？\n]{0,14}(?:${ZH})`, 'i');
const QUOTED = /"[^"\n]*"|“[^”\n]*”|「[^」\n]*」|『[^』\n]*』|`[^`\n]*`|(?<![\w])'[^'\n]*'(?!\w)/g;
// "Can you remember this?" is a request, "should I?" and "what does it mean?" are questions.
const POLITE = /^\s*(?:(?:hi|hey|ok|okay|and|also|then|so)\b[\s,]*)*(?:please\b|(?:can|could|would|will)\s+(?:you|we)\b)|(?:可以|能不能|能否|可否|可不可以|麻煩|請).{0,6}(?:幫|把|記|保存|存)/i;
const PAST = /(?:之前|剛才|剛剛|昨天|有沒有|有請|是否|為什麼|怎麼|如何|什麼|哪)/;

function memoryRequest(prompt) {
  const text = String(prompt || '').replace(QUOTED, ' ');
  let answer = null;
  for (const sentence of text.match(/[^.;!?\n。；！？]+[.;!?\n。；！？]*/g) || []) {
    if (!ASK.test(sentence)) continue;
    if (REFUSE.test(sentence)) answer = 'refuse';
    else if (/[?？]\s*$|(?:嗎|呢|什麼意思)\s*[。？?]*\s*$/.test(sentence) && (!POLITE.test(sentence) || PAST.test(sentence))) continue;
    else answer = 'ask';
  }
  return answer;
}

module.exports = { memoryRequest };
