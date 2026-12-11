// ============================================================================
// TOOL: pack_wave4.mjs (Công cụ Gom & Trích xuất Khung Xương Mã nguồn Sóng 4)
// PHIÊN BẢN: Ver 1.0
// NGÀY GIỜ TẠO: 11/12/2026 - 21:10 (GMT+7)
// NHIỆM VỤ: Chạy bằng Node.js thuần (0 thư viện ngoài) ngay trong Terminal VS Code:
//   - Chế độ `blueprint`: Nén toàn bộ 20+ tệp Sóng 4 (~25.000 dòng) xuống ~40-60 KB
//     (Ma trận 14 dấu vân tay + Imports/Exports + Hooks/Functions/State + số dòng)
//     để rà soát & tối ưu kiến trúc Sóng 4 trong 1 lượt duy nhất.
//   - Chế độ `full`: Gom 100% mã nguồn nguyên bản theo từng đợt (4a, 4b1, 4b2, 4c1..4c3).
//   - Chế độ `compact`: Lược bỏ comment dài & dòng trống thừa, giữ 100% logic.
// CÁCH DÙNG:
//   node pack_wave4.mjs blueprint all
//   node pack_wave4.mjs full 4a
//   node pack_wave4.mjs compact 4b1
//   node pack_wave4.mjs full src/features/games/QuizGame.jsx src/engines/queueEngine.js
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();

const WAVE4_GROUPS = {
  '4a': [
    'src/features/games/QuizGame.jsx',
    'src/features/games/common/gameHelpers.js',
    'src/engines/queueEngine.js',
    'src/features/games/QuizUI.jsx',
    'src/features/games/GameView.jsx',
    'src/features/games/common/GameSharedUI.jsx',
  ],
  '4b1': [
    'src/engines/exam/index.js',
    'src/engines/exam/examMemory.js',
    'src/engines/exam/examFallback.js',
    'src/engines/exam/examNormalizer.js',
    'src/engines/examProfiles.js',
  ],
  '4b2': [
    'src/features/exam/ExamUIShell.jsx',
    'src/hooks/useExamLogic.js',
    'src/features/exam/ExamReportUI.jsx',
  ],
  '4c1': [
    'src/features/games/ScrambleGame.jsx',
    'src/features/games/SpotMistakeGame.jsx',
    'src/features/games/PronunciationGame.jsx',
    'src/features/games/ImageQuizGame.jsx',
  ],
  '4c2': [
    'src/features/games/OddOneOutGame.jsx',
    'src/features/games/MatchGame.jsx',
    'src/features/games/ListeningGame.jsx',
    'src/features/games/FillBlankGame.jsx',
  ],
  '4c3': [
    'src/features/games/ReadingGame.jsx',
    'src/components/modals/NotebookModal.jsx',
    'src/features/games/ScrambleUI.jsx',
  ],
};

// 14 dấu vân tay kiến trúc dùng để đối chiếu chéo toàn bộ Sóng 4
const PATTERN_RULES = [
  { key: 'boot50ms', label: 'Boot 50ms', regex: /\bbootTimer\b|setTimeout\s*\([^)]*,\s*50\s*\)/g },
  { key: 'hasExited', label: 'hasExitedRef', regex: /\bhasExitedRef\b/g },
  { key: 'queue', label: 'QueueEngine', regex: /\b(?:QueueEngine|createQueueCoordinator|createBatchQueueCoordinator|createMockTestCoordinator)\b/g },
  { key: 'exitDisc', label: 'ExitDiscipline', regex: /\bhandleExitDiscipline\b/g },
  { key: 'sessions', label: 'game_sessions', regex: /fc_game_sessions|\bsavedState\b|\bgameSessions\b/g },
  { key: 'antiStreak', label: 'AntiStreak', regex: /\b(?:applyAntiStreak|applyAntiStreakShuffle|answerPosHistory|streakTrackerRef)\b/g },
  { key: 'retryBag', label: 'RetryBag', regex: /\b(?:pullRetryCardWithLock|addToRetryBag|removeFromRetryBag|globalRetryBag)\b/g },
  { key: 'harvest', label: 'Harvest', regex: /\b(?:onSaveToHarvest|harvestRef)\b/g },
  { key: 'timer', label: 'Timer/Interval', regex: /\bsetInterval\b|\btimeLeft\b|\belapsedTime\b/g },
  { key: 'beforeUnload', label: 'beforeunload', regex: /beforeunload/g },
  { key: 'tts', label: 'Audio/TTS', regex: /\b(?:stopSpeaking|stopAllSpeech|speak\s*\(|SpeechRecognition|speechSynthesis)\b/g },
  { key: 'storage', label: 'Storage', regex: /\b(?:safeLocalStorageSet|localStorage\.(?:get|set|remove)Item)\b/g },
  { key: 'engines', label: 'Ai/ExamEng', regex: /\b(?:ExamEngine|AiFactoryEngine|GameOfflineEngine|GameAiEngine|FallbackDataEngine)\b/g },
  { key: 'propsIO', label: 'onStart/Finish', regex: /\b(?:onStart|onFinish|onBack|onLogWrong)\b/g },
];

function dedupeList(items) {
  return Array.from(new Set(items));
}

function resolveTargetFiles(targetArgs) {
  if (!targetArgs.length || (targetArgs.length === 1 && targetArgs[0].toLowerCase() === 'all')) {
    return {
      slug: 'all',
      files: dedupeList(Object.values(WAVE4_GROUPS).flat()),
    };
  }

  const collected = [];
  const slugParts = [];

  for (const arg of targetArgs) {
    const lower = arg.toLowerCase();
    if (WAVE4_GROUPS[lower]) {
      collected.push(...WAVE4_GROUPS[lower]);
      slugParts.push(lower);
    } else {
      collected.push(arg.replace(/\\/g, '/'));
      slugParts.push(path.basename(arg, path.extname(arg)));
    }
  }

  return {
    slug: slugParts.join('_').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'custom',
    files: dedupeList(collected),
  };
}

function stripCommentsCompact(source) {
  // Loại bỏ comment khối (giữ header 8 dòng đầu) và dòng trống lặp để giảm dung lượng
  const lines = source.split(/\r?\n/);
  const header = lines.slice(0, 8).join('\n');
  const body = lines.slice(8).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return `${header}\n${body}\n`;
}

function extractFileBlueprint(relPath, content) {
  const lines = content.split(/\r?\n/);
  const totalLines = lines.length;
  const sizeKb = (Buffer.byteLength(content, 'utf8') / 1024).toFixed(1);

  // 1. Lấy Version từ header (nếu có)
  const headerText = lines.slice(0, 15).join('\n');
  const verMatch = headerText.match(/PHIÊN BẢN:\s*([^\r\n]+)/i);
  const version = verMatch ? verMatch[1].trim() : 'N/A';

  // 2. Lấy Imports & Exports
  const imports = [];
  const exportsList = [];
  const symbols = [];
  const statesAndRefs = [];
  const criticalCalls = [];

  let inMultilineImport = false;
  let importBuffer = '';

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    const raw = lines[i];
    const trimmed = raw.trim();

    // Gom import (kể cả import nhiều dòng)
    if (inMultilineImport) {
      importBuffer += ' ' + trimmed;
      if (trimmed.includes(' from ') || trimmed.endsWith(';')) {
        imports.push(importBuffer.replace(/\s+/g, ' ').trim());
        importBuffer = '';
        inMultilineImport = false;
      }
      continue;
    }
    if (trimmed.startsWith('import ')) {
      if (trimmed.includes(' from ') || /^import\s+['"]/.test(trimmed)) {
        imports.push(trimmed.replace(/\s+/g, ' '));
      } else {
        inMultilineImport = true;
        importBuffer = trimmed;
      }
      continue;
    }

    // Export declarations
    if (/^export\s+(?:default\s+)?(?:async\s+)?(?:function|const|let|class|\{)/.test(trimmed)) {
      exportsList.push(`L${lineNo}: ${trimmed.slice(0, 130)}`);
    }

    // Top-level & hook-level functions / components / callbacks / effects
    if (
      /^(?:export\s+)?(?:async\s+)?function\s+[A-Za-z0-9_$]+\s*\(/.test(trimmed) ||
      /^(?:export\s+)?const\s+[A-Za-z0-9_$]+\s*=\s*(?:async\s*)?\([^)]*\)\s*=>/.test(trimmed) ||
      /^const\s+[A-Za-z0-9_$]+\s*=\s*use(?:Callback|Memo)\s*\(/.test(trimmed) ||
      /^useEffect\s*\(\s*\(\)\s*=>/.test(trimmed)
    ) {
      symbols.push(`L${lineNo}: ${trimmed.slice(0, 130)}`);
    }

    // States & Refs
    const stateMatch = trimmed.match(/^const\s+\[([^\]]+)\]\s*=\s*useState\s*\(([^)]*)\)/);
    if (stateMatch) {
      statesAndRefs.push(`L${lineNo}: state [${stateMatch[1].trim()}] = (${stateMatch[2].trim().slice(0, 40)})`);
    } else {
      const refMatch = trimmed.match(/^const\s+([A-Za-z0-9_$]+)\s*=\s*useRef\s*\(([^)]*)\)/);
      if (refMatch) {
        statesAndRefs.push(`L${lineNo}: ref ${refMatch[1]} = (${refMatch[2].trim().slice(0, 40)})`);
      }
    }

    // Ghi nhận nguyên văn các lời gọi trọng yếu cần đối chiếu chữ ký hợp đồng
    if (
      /(?:onSaveToHarvest|harvestRef\.current|handleExitDiscipline|applyAntiStreak|pullRetryCardWithLock|createQueueCoordinator|createBatchQueueCoordinator|onFinish|onStart)\s*\(/.test(trimmed) &&
      !trimmed.startsWith('//') &&
      !trimmed.startsWith('*')
    ) {
      criticalCalls.push(`L${lineNo}: ${trimmed.slice(0, 140)}`);
    }
  }

  // 3. Quét ma trận 14 dấu vân tay
  const patternCounts = {};
  for (const rule of PATTERN_RULES) {
    const matches = content.match(rule.regex);
    patternCounts[rule.key] = matches ? matches.length : 0;
  }

  return {
    relPath,
    totalLines,
    sizeKb,
    version,
    imports,
    exportsList,
    symbols,
    statesAndRefs,
    criticalCalls,
    patternCounts,
  };
}

function buildBlueprintReport(slug, targetFiles) {
  const results = [];
  const missing = [];
  let grandLines = 0;
  let grandBytes = 0;

  for (const relPath of targetFiles) {
    const fullPath = path.join(ROOT_DIR, relPath);
    if (!fs.existsSync(fullPath)) {
      missing.push(relPath);
      continue;
    }
    const content = fs.readFileSync(fullPath, 'utf8');
    grandLines += content.split(/\r?\n/).length;
    grandBytes += Buffer.byteLength(content, 'utf8');
    results.push(extractFileBlueprint(relPath, content));
  }

  const out = [];
  out.push(`# 🩻 BẢN ĐỒ KHUNG XƯƠNG MÃ NGUỒN SÓNG 4 (\`blueprint:${slug}\`)`);
  out.push('');
  out.push(`- **Thời điểm quét:** ${new Date().toLocaleString('vi-VN')}`);
  out.push(`- **Tổng số tệp quét được:** **${results.length}/${targetFiles.length}** tệp | **${grandLines.toLocaleString('en-US')}** dòng | **${(grandBytes / 1024).toFixed(1)} KB** gốc`);
  if (missing.length) {
    out.push(`- **Tệp không tìm thấy (${missing.length}):** ${missing.map((f) => `\`${f}\``).join(', ')}`);
  }
  out.push('');

  // Bảng Ma trận Dấu vân tay 14 cột
  out.push('## 1. MA TRẬN ĐỐI CHIẾU 14 DẤU VÂN TAY HẠ TẦNG (SO KHỚP 10 MINI-GAMES & PHÒNG THI)');
  out.push('');
  const headerCols = ['Tệp', 'Dòng', ...PATTERN_RULES.map((r) => r.label)];
  out.push(`| ${headerCols.join(' | ')} |`);
  out.push(`| ${headerCols.map((_, idx) => (idx === 0 ? ':---' : '---:')).join(' | ')} |`);

  for (const item of results) {
    const shortName = path.basename(item.relPath);
    const cols = [
      `\`${shortName}\``,
      String(item.totalLines),
      ...PATTERN_RULES.map((r) => (item.patternCounts[r.key] > 0 ? String(item.patternCounts[r.key]) : '·')),
    ];
    out.push(`| ${cols.join(' | ')} |`);
  }
  out.push('');

  // Chi tiết khung xương từng tệp
  out.push('## 2. CHI TIẾT KHUNG XƯƠNG TỪNG TỆP');
  out.push('');

  for (let i = 0; i < results.length; i += 1) {
    const item = results[i];
    out.push(`### [${i + 1}/${results.length}] \`${item.relPath}\` (${item.totalLines} dòng · ${item.sizeKb} KB · ${item.version})`);
    out.push('');

    if (item.exportsList.length) {
      out.push('**Exports:**');
      for (const e of item.exportsList) out.push(`- \`${e}\``);
      out.push('');
    }

    if (item.imports.length) {
      out.push('**Imports:**');
      for (const imp of item.imports) out.push(`- \`${imp}\``);
      out.push('');
    }

    if (item.statesAndRefs.length) {
      out.push(`**States & Refs (${item.statesAndRefs.length}):**`);
      out.push('```text');
      out.push(item.statesAndRefs.join('\n'));
      out.push('```');
      out.push('');
    }

    if (item.symbols.length) {
      out.push(`**Functions / Hooks / Effects (${item.symbols.length}):**`);
      out.push('```text');
      out.push(item.symbols.join('\n'));
      out.push('```');
      out.push('');
    }

    if (item.criticalCalls.length) {
      out.push(`**Lời gọi Hợp đồng Trọng yếu (${item.criticalCalls.length}):**`);
      out.push('```text');
      out.push(item.criticalCalls.join('\n'));
      out.push('```');
      out.push('');
    }
  }

  return {
    outputName: `wave4_blueprint_${slug}.md`,
    text: out.join('\n'),
    foundCount: results.length,
    missingCount: missing.length,
    grandLines,
  };
}

function buildCodeBundle(mode, slug, targetFiles) {
  const chunks = [];
  const missing = [];
  let foundCount = 0;
  let grandLines = 0;

  chunks.push(`// ============================================================================`);
  chunks.push(`// WAVE 4 BUNDLE (${mode.toUpperCase()}: ${slug}) — Generated ${new Date().toLocaleString('vi-VN')}`);
  chunks.push(`// FILES REQUESTED: ${targetFiles.length}`);
  chunks.push(`// ============================================================================\n`);

  for (let i = 0; i < targetFiles.length; i += 1) {
    const relPath = targetFiles[i];
    const fullPath = path.join(ROOT_DIR, relPath);
    if (!fs.existsSync(fullPath)) {
      missing.push(relPath);
      chunks.push(`// [MISSING FILE]: ${relPath}\n`);
      continue;
    }
    const raw = fs.readFileSync(fullPath, 'utf8');
    const body = mode === 'compact' ? stripCommentsCompact(raw) : raw;
    const lineCount = body.split(/\r?\n/).length;
    foundCount += 1;
    grandLines += lineCount;

    chunks.push(`// >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>`);
    chunks.push(`// BEGIN FILE [${foundCount}/${targetFiles.length}]: ${relPath} (${lineCount} lines)`);
    chunks.push(`// >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>`);
    chunks.push(body.trimEnd());
    chunks.push(`// <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<`);
    chunks.push(`// END FILE: ${relPath}`);
    chunks.push(`// <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<\n`);
  }

  return {
    outputName: `wave4_${mode}_${slug}.txt`,
    text: chunks.join('\n'),
    foundCount,
    missingCount: missing.length,
    grandLines,
  };
}

function main() {
  const args = process.argv.slice(2);
  const rawMode = (args[0] || 'blueprint').toLowerCase();
  const validModes = new Set(['blueprint', 'full', 'compact']);

  const mode = validModes.has(rawMode) ? rawMode : 'blueprint';
  const targetArgs = validModes.has(rawMode) ? args.slice(1) : args;
  const { slug, files } = resolveTargetFiles(targetArgs);

  const result = mode === 'blueprint'
    ? buildBlueprintReport(slug, files)
    : buildCodeBundle(mode, slug, files);

  const outputPath = path.join(ROOT_DIR, result.outputName);
  fs.writeFileSync(outputPath, result.text, 'utf8');

  const outBytes = Buffer.byteLength(result.text, 'utf8');
  const outKb = (outBytes / 1024).toFixed(1);
  const estTokens = Math.round(outBytes / 3.8).toLocaleString('en-US');

  console.log('\n====================================================================');
  console.log(`✅ PACK WAVE 4 HOÀN TẤT [${mode.toUpperCase()} -> ${result.outputName}]`);
  console.log('====================================================================');
  console.log(`• Tệp đã gom   : ${result.foundCount}/${files.length} (Thiếu: ${result.missingCount})`);
  console.log(`• Tổng số dòng : ${result.grandLines.toLocaleString('en-US')} dòng`);
  console.log(`• Dung lượng   : ${outKb} KB (~${estTokens} tokens ước tính)`);
  console.log(`• Đường dẫn    : ${outputPath}`);
  console.log('====================================================================\n');
}

main();