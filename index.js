const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

// 安全说明：
// - 使用 execFileSync 直接启动 ffmpeg，不经过 shell，参数以数组形式传入，避免命令注入；
// - 通过 FFMPEG_INPUT / FFMPEG_WATERMARK / FFMPEG_GIF_WATERMARK / FFMPEG_OUTPUT_DIR 可覆盖输入与输出目录；
// - 输入仅允许本地文件或 http(s) 地址，并限制 ffmpeg 可用协议，避免 file/concat 等协议被滥用来读取任意文件；
// - 所有输出写入 OUTPUT_DIR（默认当前目录），文件名固定，不会覆盖输入文件。

const ALLOWED_PROTOCOLS = 'file,http,https,tcp,tls,crypto';

function resolveInput(value, name) {
	if (typeof value !== 'string' || value.trim() === '') {
		throw new Error(`${name} 不能为空`);
	}
	if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:\/\//i.test(value)) {
		// 拒绝 file:, concat:, subfile:, pipe: 等协议形式的输入
		if (!/^[a-zA-Z]:[\\/]/.test(value)) {
			throw new Error(`${name} 仅支持本地文件路径或 http(s) 地址: ${value}`);
		}
	}
	if (/^-/.test(value)) {
		// 防止以 - 开头的值被 ffmpeg 当作选项
		return `./${value}`;
	}
	return value;
}

const INPUT = resolveInput(
	process.env.FFMPEG_INPUT || 'https://vjs.zencdn.net/v/oceans.mp4',
	'FFMPEG_INPUT'
);
const WATERMARK = resolveInput(
	process.env.FFMPEG_WATERMARK ||
		'https://cdn.pixabay.com/photo/2021/11/26/20/45/lantern-6826697_1280.jpg',
	'FFMPEG_WATERMARK'
);
const GIF_WATERMARK = resolveInput(
	process.env.FFMPEG_GIF_WATERMARK ||
		'https://i.giphy.com/media/v1.Y2lkPTc5MGI3NjExcG5neGdsc2NqanQ1ZHNubzU1NWlpZnBsanFiYWVjbWNnMDlzZHA4ayZlcD12MV9pbnRlcm5hbF9naWZfYnlfaWQmY3Q9Zw/EECy1Cp6nyV9e/giphy.gif',
	'FFMPEG_GIF_WATERMARK'
);
const OUTPUT_DIR = path.resolve(process.env.FFMPEG_OUTPUT_DIR || '.');
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
const out = (name) => path.join(OUTPUT_DIR, name);

function ffmpeg(args) {
	execFileSync(
		process.env.FFMPEG_BIN || 'ffmpeg',
		['-nostdin', '-hide_banner', '-y', ...args],
		{ stdio: 'inherit', shell: false }
	);
}

const inputOpts = ['-protocol_whitelist', ALLOWED_PROTOCOLS];

// basic format conversion/get audio from video you just need change output result suffix
// 基本格式转化 可以通过修改 输出物后缀 比如test.gif test.avi
// 如果像提取视频音频 可以直接修改后缀test.mp3
ffmpeg([...inputOpts, '-i', INPUT, out('test.mp3')]);

// https://nodejs.org/api/child_process.html#optionsstdio
// 'inherit': Pass through the corresponding stdio stream to/from the parent process.
// In the first three positions, this is equivalent to process.stdin, process.stdout, and process.stderr, respectively.
// In any other position, equivalent to 'ignore'.

// clip video from 1s to 5s [ -ss 1 -to 5 ]
// https://www.ffmpeg.org/ffmpeg.html#Main-options
// -ss position (input/output)
// 裁剪视频从第10秒到第20秒 最后只有9s (10,20) total 9s 20-10-1=9
ffmpeg([...inputOpts, '-ss', '10', '-to', '20', '-i', INPUT, out('test2.mp4')]);

// watermark
// 加水印
// https://www.ffmpeg.org/ffmpeg.html#Filtering
// -c:a copy：音频直接拷贝，不重新编码。
// overlay=10:10

// 静态图片水印
ffmpeg([
	...inputOpts, '-i', INPUT,
	...inputOpts, '-i', WATERMARK,
	'-filter_complex', 'overlay=10:10',
	'-c:a', 'copy',
	out('test3.mp4'),
]);

// 动态文字水印：文字写入临时 textfile，避免 drawtext 过滤器内的转义 / 注入问题
const textDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ffmpeg-basic-'));
const textFile = path.join(textDir, 'watermark.txt');
try {
	fs.writeFileSync(textFile, process.env.FFMPEG_WATERMARK_TEXT || 'ethanshen', { mode: 0o600 });
	const escapedTextFile = textFile.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\\\'");
	ffmpeg([
		...inputOpts, '-i', INPUT,
		'-vf', `drawtext=textfile='${escapedTextFile}':expansion=none:fontcolor=white:fontsize=24:x=10:y=10`,
		'-c:a', 'copy',
		out('test4.mp4'),
	]);
} finally {
	fs.rmSync(textDir, { recursive: true, force: true });
}

// 动态图片水印（GIF 动画）
ffmpeg([
	...inputOpts, '-i', INPUT,
	...inputOpts, '-i', GIF_WATERMARK,
	'-filter_complex', 'overlay=W-w-10:H-h-10',
	'-c:a', 'copy',
	out('test5.mp4'),
]);
