# Third-party notices

## Javis603/token-monitor

Token Guardian's provider approach (which local sign-in to read, which usage endpoint to call, and
how to label the windows) is adapted from [Javis603/token-monitor](https://github.com/Javis603/token-monitor),
written fresh rather than copied. Relevant upstream commits:

- `b01f2f33` — Claude and Codex limits (Claude OAuth usage endpoint, Codex app-server RPC)
- `cc79febc` — Codex limits over ChatGPT's usage endpoint

The window's visual style (dark slate panel, monospace labels, large total, thin limit bars) is adapted
from token-monitor's renderer, and the two provider icons in `src/ui/icons/` (`claude.svg`, `codex.svg`)
are copied from its `assets/icons/` with only the inline size and style attributes removed. The other
icons in that folder were drawn for Token Guardian.

The Claude mark is a trademark of Anthropic and the OpenAI mark is a trademark of OpenAI. They are used
only to identify the tools whose usage is shown; Token Guardian is not affiliated with or endorsed by
either company.

```
MIT License

Copyright (c) 2026 Javis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Earlier project history

Before this restart, the repository was Token Guardian, built on
[xiufengsun/TokenTracker](https://github.com/xiufengsun/TokenTracker) (MIT, Copyright (c) 2026 xiufengsun).
That code is preserved unchanged on the `archive/guardian-v1` branch with its original license and
notices. None of it is included in this version.

## ryoppippi/ccusage

How Token Guardian counts tokens from local logs (deduplicating Claude Code's per-content-block lines
by message id across session and subagent files, and reading Codex's cumulative `token_count` totals) follows
the approach documented by [ryoppippi/ccusage](https://github.com/ryoppippi/ccusage), written fresh
rather than copied. ccusage was also used to cross-check Token Guardian's totals.

```
MIT License

Copyright (c) 2025 ryoppippi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
