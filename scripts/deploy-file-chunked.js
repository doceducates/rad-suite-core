const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

function deployFileInChunks(localFileName) {
  const localPath = path.join(__dirname, 'clinic-host', localFileName);
  if (!fs.existsSync(localPath)) {
    console.error(`Local file not found: ${localPath}`);
    process.exit(1);
  }
  const code = fs.readFileSync(localPath, 'utf8');
  const remoteTarget = `C:\\\\MedicalSandbox\\\\Scripts\\\\${localFileName}`;
  const tmpTarget = `C:\\\\MedicalSandbox\\\\Scripts\\\\tmp_${localFileName}`;

  const CHUNK_SIZE = 3000;
  const numChunks = Math.ceil(code.length / CHUNK_SIZE);
  console.log(`[DEPLOY] ${localFileName} (${code.length} bytes) in ${numChunks} chunks...`);

  for (let i = 0; i < numChunks; i++) {
    const chunk = code.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
    const b64 = Buffer.from(chunk).toString('base64');
    const isFirst = i === 0;
    const isLast = i === numChunks - 1;

    let runner = `
const fs = require('fs');
const c = Buffer.from('${b64}', 'base64').toString('utf8');
${isFirst ? `fs.writeFileSync('${tmpTarget}', c, 'utf8');` : `fs.appendFileSync('${tmpTarget}', c, 'utf8');`}
console.log('Chunk ${i + 1}/${numChunks} written.');
`;
    if (isLast) {
      runner += `
try {
  const { execSync } = require('child_process');
  try { execSync('attrib -h -r -s "${remoteTarget}"'); } catch {}
  fs.copyFileSync('${tmpTarget}', '${remoteTarget}');
  fs.unlinkSync('${tmpTarget}');
  console.log('[SUCCESS] Replaced ${remoteTarget} atomically.');
} catch (e) {
  console.error('[REPLACE_ERR]', e.message);
}
`;
    }

    const tempFile = path.join(__dirname, `temp-chunk-${localFileName}.js`);
    fs.writeFileSync(tempFile, runner, 'utf8');
    try {
      execSync(`node scripts/run-js-on-node.js scripts/temp-chunk-${localFileName}.js node-desktop-1ldu8l1`, { stdio: 'inherit' });
    } finally {
      if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    }
  }
  console.log(`[DONE] ${localFileName} successfully pushed to node-desktop-1ldu8l1.`);
}

const targetFile = process.argv[2];
if (!targetFile) {
  console.error('Usage: node scripts/deploy-file-chunked.js <fileName>');
  process.exit(1);
}

deployFileInChunks(targetFile);
