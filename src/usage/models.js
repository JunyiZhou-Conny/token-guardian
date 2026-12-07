"use strict";

// Context window (in tokens) per Claude model, as listed in Anthropic's model documentation on
// CONTEXT_AS_OF (Claude docs, "Models overview"). Exact model ids only (after the same normalization as the price table). A model missing here
// yields a null window, and the Sessions view says "context unknown" instead of guessing.
// Codex needs no table: its logs record `model_context_window` with every token report.

const { normalizeClaudeModel } = require("./prices");

const CONTEXT_AS_OF = "2026-11-03";

const MILLION = 1_000_000;

const CLAUDE_CONTEXT = {
  "claude-fable-5-2": MILLION,
  "claude-fable-5-1": MILLION,
  "claude-fable-5": MILLION,
  "claude-opus-5-5": MILLION,
  "claude-opus-5": MILLION,
  "claude-opus-4-8": MILLION,
  "claude-opus-4-7": MILLION,
  "claude-opus-4-6": MILLION,
  "claude-sonnet-5-5": MILLION,
  "claude-sonnet-5": MILLION,
  "claude-sonnet-4-6": MILLION,
  "claude-haiku-5-5": MILLION,
  "claude-haiku-4-5": 200_000,
};

function claudeContextWindow(model) {
  return CLAUDE_CONTEXT[normalizeClaudeModel(model)] || null;
}

module.exports = { CONTEXT_AS_OF, CLAUDE_CONTEXT, claudeContextWindow };
