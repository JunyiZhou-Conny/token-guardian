"use strict";

// API-equivalent cost: what the standard API tier would charge for the same requests.
// USD per million tokens, read on PRICES_AS_OF from the official pages:
//   Anthropic: https://platform.claude.com/docs/en/about-claude/pricing
//   OpenAI:    https://developers.openai.com/api/docs/pricing and /api/docs/models/<id>
// Exact model ids only. A model missing here, or a pricing mode we have no published rate for,
// yields a null cost; the UI then says how many tokens are unpriced instead of guessing.

const PRICES_AS_OF = "2026-11-19";

// input, 5-minute cache write, 1-hour cache write, cache read, output
const claude = (input, write5m, write1h, read, output, extra = {}) => ({ input, write5m, write1h, read, output, ...extra });

const CLAUDE = {
  "claude-fable-5-2": claude(8, 10, 16, 0.2, 40, { fast: { input: 16, output: 80 } }),
  "claude-mythos-5-2": claude(8, 10, 16, 0.2, 40, { fast: { input: 16, output: 80 } }),
  "claude-fable-5-1": claude(10, 12.5, 20, 0.25, 50),
  "claude-mythos-5-1": claude(10, 12.5, 20, 0.25, 50),
  "claude-fable-5": claude(10, 12.5, 20, 1, 50),
  "claude-mythos-5": claude(10, 12.5, 20, 1, 50),
  "claude-opus-5-5": claude(4, 5, 8, 0.2, 20, { fast: { input: 8, output: 40 } }),
  "claude-opus-5": claude(5, 6.25, 10, 0.5, 25, { fast: { input: 10, output: 50 } }),
  "claude-opus-4-8": claude(5, 6.25, 10, 0.5, 25, { fast: { input: 10, output: 50 } }),
  "claude-opus-4-7": claude(5, 6.25, 10, 0.5, 25),
  "claude-opus-4-6": claude(5, 6.25, 10, 0.5, 25),
  "claude-opus-4-5": claude(5, 6.25, 10, 0.5, 25),
  "claude-opus-4-1": claude(15, 18.75, 30, 1.5, 75),
  "claude-opus-4": claude(15, 18.75, 30, 1.5, 75),
  "claude-sonnet-5-5": claude(2, 2.5, 4, 0.1, 10),
  "claude-sonnet-5": claude(2, 2.5, 4, 0.2, 10),
  "claude-sonnet-4-6": claude(3, 3.75, 6, 0.3, 15),
  "claude-sonnet-4-5": claude(3, 3.75, 6, 0.3, 15),
  "claude-sonnet-4": claude(3, 3.75, 6, 0.3, 15),
  // Haiku 5.5 bills the whole request at the higher row when its prompt is over 100K tokens.
  "claude-haiku-5-5": claude(0.1, 0.125, 0.2, 0.01, 0.5, { longPrompt: { over: 100_000, rates: claude(0.5, 0.625, 1, 0.05, 2.5) } }),
  "claude-haiku-4-5": claude(1, 1.25, 2, 0.1, 5),
};

// input, cached input, output, 30-minute cache write (null: no separate write price)
const openai = (input, cached, output, write, extra = {}) => ({ input, cached, output, write, ...extra });
// Over 272K input tokens. GPT-6.x doubles input and cache rates; for GPT-5.4..5.6 the page does
// not say what happens to cached input, so those long prompts stay unpriced.
const LONG_6 = { over: 272_000, input: 2, cached: 2, output: 1.5 };
const LONG_5 = { over: 272_000, input: 2, cached: null, output: 1.5 };

const OPENAI = {
  "gpt-6.2-astra": openai(8, 0.4, 40, 10, { long: LONG_6, fast: 2 }),
  "gpt-6.2-sol": openai(2, 0.1, 10, 2.5, { long: LONG_6, fast: 2 }),
  "gpt-6-astra": openai(10, 1, 50, 12.5, { long: LONG_6, fast: 2 }),
  "gpt-6.1-sol": openai(2, 0.1, 10, 2.5, { long: LONG_6, fast: 2 }),
  "gpt-6.1-terra": openai(1, 0.05, 5, 1.25, { long: LONG_6, fast: 2 }),
  "gpt-6-sol": openai(2, 0.2, 10, 2.5, { long: LONG_6, fast: 2 }),
  "gpt-6-luna": openai(0.1, 0.01, 0.5, 0.125, { long: LONG_6, fast: 2 }),
  // Promotional price on PRICES_AS_OF (announced to end late November 2026).
  "gpt-5.6-sol": openai(4, 0.4, 20, 5, { long: LONG_5 }),
  "gpt-5.6-terra": openai(2, 0.2, 12, 2.5, { long: LONG_5 }),
  "gpt-5.6-luna": openai(0.2, 0.02, 1.2, 0.25, { long: LONG_5 }),
  "gpt-5.5": openai(5, 0.5, 30, null, { long: LONG_5, fast: 2.5 }),
  "gpt-5.4": openai(2.5, 0.25, 15, null, { long: LONG_5 }),
  "gpt-5.4-mini": openai(0.75, 0.075, 4.5, null),
  "gpt-5.4-nano": openai(0.2, 0.02, 1.25, null),
  "gpt-5.3-codex": openai(1.75, 0.175, 14, null),
  "gpt-5.2-codex": openai(1.75, 0.175, 14, null),
  "gpt-5.2": openai(1.75, 0.175, 14, null),
  "gpt-5.1-codex-max": openai(1.25, 0.125, 10, null),
  "gpt-5.1-codex": openai(1.25, 0.125, 10, null),
  "gpt-5.1": openai(1.25, 0.125, 10, null),
  "gpt-5-codex": openai(1.25, 0.125, 10, null),
  "gpt-5": openai(1.25, 0.125, 10, null),
  "gpt-5.1-codex-mini": openai(0.25, 0.025, 2, null),
  "gpt-5-mini": openai(0.25, 0.025, 2, null),
  "codex-mini-latest": openai(1.5, 0.375, 6, null),
  "o3": openai(2, 0.5, 8, null),
  "o4-mini": openai(1.1, 0.275, 4.4, null),
};

const PER_TOKEN = 1 / 1_000_000;

// "us.anthropic.claude-opus-4-5-20251101-v1:0" -> "claude-opus-4-5"; "claude-opus-5-5[1m]" -> "claude-opus-5-5"
function normalizeClaudeModel(model) {
  if (typeof model !== "string") return null;
  return model
    .replace(/^(?:[a-z]+\.)?anthropic\./, "")
    .replace(/\[[^\]]*\]$/, "")
    .replace(/-v\d+(?::\d+)?$/, "")
    .replace(/-\d{8}$/, "")
    .toLowerCase();
}

function claudeCost(event) {
  const base = CLAUDE[normalizeClaudeModel(event.model)];
  if (!base) return null;
  const prompt = event.input + event.cacheRead + event.cacheWrite5m + event.cacheWrite1h;
  let rates = base.longPrompt && prompt > base.longPrompt.over ? base.longPrompt.rates : base;
  if (event.speed === "fast") {
    if (!base.fast) return null;
    // Cache multipliers apply on top of the fast input rate.
    const factor = base.fast.input / base.input;
    rates = { input: base.fast.input, output: base.fast.output, write5m: base.write5m * factor, write1h: base.write1h * factor, read: base.read * factor };
  } else if (event.speed !== "standard") {
    return null;
  }
  let geo = 1;
  if (event.geo === "us") geo = 1.1;
  else if (event.geo && event.geo !== "global") return null;
  const cost = event.input * rates.input + event.output * rates.output + event.cacheRead * rates.read
    + event.cacheWrite5m * rates.write5m + event.cacheWrite1h * rates.write1h;
  return cost * PER_TOKEN * geo;
}

function codexCost(event) {
  const base = OPENAI[event.model];
  if (!base) return null;
  let tier = 1;
  if (event.tier === "priority" || event.tier === "fast") {
    if (!base.fast) return null;
    tier = base.fast;
  } else if (event.tier !== "default" && event.tier !== "auto") {
    return null;
  }
  let input = base.input;
  let cached = base.cached;
  let output = base.output;
  if (base.long && event.input > base.long.over) {
    if (base.long.cached === null) return null;
    input *= base.long.input;
    cached *= base.long.cached;
    output *= base.long.output;
  }
  // How cache-write tokens relate to input_tokens is not documented; never seen non-zero so far.
  if (event.cacheWrite > 0) return null;
  const uncached = Math.max(0, event.input - event.cachedInput);
  return (uncached * input + event.cachedInput * cached + event.output * output) * PER_TOKEN * tier;
}

function eventCost(event) {
  return event.provider === "claude" ? claudeCost(event) : codexCost(event);
}

// Every token the request processed: prompt (uncached + cached + written) plus output.
function eventTokens(event) {
  if (event.provider === "claude") return event.input + event.cacheRead + event.cacheWrite5m + event.cacheWrite1h + event.output;
  return event.input + event.output; // Codex input_tokens already includes cached input
}

module.exports = { PRICES_AS_OF, eventCost, eventTokens, normalizeClaudeModel, CLAUDE, OPENAI };
