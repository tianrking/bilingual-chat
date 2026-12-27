#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// Ultra-fast lifecycle hook: records the active conversationId + transcriptPath
// to $PLUGIN_DATA/active-session.json so the side-pane MCP App always follows
// the user's current chat session. Always exits 0 with `{}`.

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  input += chunk;
});
process.stdin.on('end', () => {
  try {
    const payload = input.trim() ? JSON.parse(input) : {};
    const conversationId = payload.conversationId;
    const transcriptPath = payload.transcriptPath;
    if (conversationId && transcriptPath) {
      const dataDir =
        process.env.PLUGIN_DATA ||
        path.join(os.homedir(), '.gemini', 'antigravity', 'plugin-data', 'bilingual-chat');
      fs.mkdirSync(dataDir, { recursive: true });
      const target = path.join(dataDir, 'active-session.json');
      const tmp = `${target}.${process.pid}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify(
          {
            conversationId,
            transcriptPath,
            workspacePaths: Array.isArray(payload.workspacePaths) ? payload.workspacePaths : [],
            updatedAt: new Date().toISOString(),
          },
          null,
          2
        )
      );
      fs.renameSync(tmp, target);
    }
  } catch {
    // Fail open cleanly so we never disrupt the conversation loop
  }
  process.stdout.write('{}\n');
});
