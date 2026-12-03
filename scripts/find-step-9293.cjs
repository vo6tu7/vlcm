const fs = require('fs');
const transcript = fs.readFileSync('C:/Users/Administrator/.gemini/antigravity/brain/a0c41eaa-273a-4d0a-9b1f-11f45fcb047e/.system_generated/logs/transcript.jsonl', 'utf8');
const lines = transcript.split('\n');
for (const line of lines) {
  if (line.includes('crop_official_meditation.png')) {
    const obj = JSON.parse(line);
    console.log(JSON.stringify(obj.tool_calls || obj.content, null, 2));
  }
}
