'use client';

// Bilingual UI support: English stays primary (it is an English-learning app),
// Chinese annotations are shown alongside when bilingual mode is on.
// The choice persists in localStorage. Added per user request (overrides the
// original English-only UI constraint).

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type LangMode = 'en' | 'bi';

const STORAGE_KEY = 'lingualab-lang';

/** English UI string -> Chinese annotation. Missing keys fall back to English. */
export const ZH: Record<string, string> = {
  // Navigation
  'Daily Drill': '每日打字练习',
  'Dictation': '听写',
  'Reading Lab': '阅读实验室',
  'Speaking': '口语',
  'Writing': '写作',
  'Review': '复习',
  'Wordbook': '词书',
  'Dashboard': '仪表盘',
  'Practice': '练习',
  'Remember': '记忆',
  'Progress': '进度',
  'Offline-first · your data stays in your own database': '离线优先 · 数据保存在你自己的数据库中',

  // Deck picker
  'Pick a deck, type each word from its hint, and build your academic vocabulary.':
    '选择一个词库，根据提示打出单词，积累学术词汇。',
  'Academic Word List': '学术词表',
  'CS & Technical Terms': '计算机专业术语',
  'IELTS Core Vocabulary': '雅思核心词汇',
  'High-frequency IELTS words across common exam topics.': '覆盖常考话题的雅思高频词汇。',
  'Business Core Vocabulary': '商科核心词汇',
  'High-frequency business terms across finance, marketing, management and accounting.': '覆盖金融、市场、管理与会计的商科高频词汇。',
  'My Wordbook': '我的词书',
  'Paper Terms': '论文术语',
  'High-frequency academic vocabulary for lectures and papers.': '讲座与论文中的高频学术词汇。',
  'Core computer science terms you meet in labs and docs.': '实验课与文档中常见的计算机核心术语。',
  'Your custom deck: missed words and JSON imports.': '你的自定义词库：错词与 JSON 导入。',
  'Terms you pushed from Reading Lab annotations.': '从阅读实验室标注推入的术语。',
  'Import or miss some words first.': '先导入或打错一些单词。',

  // Drill
  'Loading deck…': '词库加载中…',
  'This deck is empty.': '这个词库是空的。',
  'Back to decks': '返回词库选择',
  '← Decks': '← 词库',
  'Type the word': '打出这个单词',
  'Type the word, then press Enter': '打出单词后按回车',
  '🔊 Play (Alt+R)': '🔊 播放 (Alt+R)',
  'Reveal (Ctrl+Enter)': '显示答案 (Ctrl+Enter)',
  'Skip (Tab)': '跳过 (Tab)',
  'Continue (Enter)': '继续 (Enter)',
  'Press Enter to continue.': '按回车继续。',
  'Speech synthesis is unavailable in this browser; audio is disabled.': '此浏览器不支持语音合成，发音已禁用。',
  'Session complete': '本轮完成',
  'Missed words were added to your wordbook and scheduled for review.': '错词已加入词书并安排复习。',
  'Missed words': '错词',
  'saved to Wordbook': '已存入词书',
  'Perfect run — every word correct.': '全对，完美一轮。',
  'Drill again': '再练一轮',
  'skipped': '已跳过',
  'revealed': '已揭示',

  // Stats
  'WPM': '打字速度',
  'Accuracy': '准确率',
  'Correct': '正确',
  'Words': '词数',
  'Streak': '连续打卡',
  'Avg WPM': '平均速度',
  'Avg accuracy': '平均准确率',
  'Due now': '待复习',
  'Reviewed': '已复习',
  'Recall': '回忆率',
  'Again': '重来',
  'Segments': '句段数',
  'Words to wordbook': '入词书词数',
  'Your turns': '你的回合',
  'Phrases extracted': '提取短语',
  'days in a row': '连续天数',
  'all sessions': '全部会话',

  // Review
  'SRS Review': '间隔复习',
  'Due cards and new cards have separate daily caps.': '到期卡和新卡各有每日上限。',
  'New cards/day': '每日新卡',
  'Due': '到期',
  'New': '新卡',
  'Deck progress': '词库进度',
  'Next batch': '下一组',
  'Daily limit': '每日上限',
  'Daily limit reached': '今日额度已用完',
  'All caught up': '全部复习完毕',
  'No cards are due right now. Come back later.': '现在没有到期的卡片，稍后再来。',
  'Review complete': '复习完成',
  'Schedules updated and saved to your database.': '复习计划已更新并保存。',
  'scored sessions': '计分会话',
  'Could not load the review queue': '无法加载复习队列',
  'Could not load this deck': '无法加载这个词库',
  'Try again': '重试',
  'Refresh queue': '刷新队列',
  'How well did you recall it?': '你回忆得怎么样？',
  'Recall the meaning, then reveal.': '先回忆词义，再揭示。',
  'Reveal (Enter)': '揭示 (Enter)',
  'Hard': '困难',
  'Good': '良好',
  'Easy': '简单',
  'reveal': '揭示',
  'rate': '评分',
  'replay audio': '重播发音',

  // Wordbook
  'Missed drill words land here automatically. Add, import or export your custom deck.':
    '练习中的错词会自动进入这里。可添加、导入或导出你的词库。',
  'Import JSON': '导入 JSON',
  'Export JSON': '导出 JSON',
  'Add a word': '添加单词',
  'Add card': '添加卡片',
  'Card added.': '卡片已添加。',
  'Word / term *': '单词 / 术语 *',
  'Chinese meaning': '中文释义',
  'Example sentence': '例句',
  'lapses': '遗忘次数',
  'due': '到期',
  'Your wordbook is empty': '词书还是空的',
  'Miss a word in Daily Drill or Dictation and it lands here automatically — or add one above.':
    '在打字练习或听写中打错的词会自动进入这里，也可以在上方手动添加。',

  // Dashboard
  'Your practice at a glance.': '你的练习情况一览。',
  'Practice calendar': '打卡日历',
  'WPM trend': '速度趋势',
  'Accuracy trend': '准确率趋势',
  'Cards by source': '卡片来源分布',
  'Weakest terms': '最薄弱词汇',
  'Recent sessions': '最近会话',
  'No lapses recorded yet — nice.': '还没有遗忘记录，不错。',
  'Finish a drill or review to see history here.': '完成一轮练习或复习后，这里会显示历史。',
  'less': '少',
  'more': '多',
  'Date': '日期',
  'Type': '类型',
  'Lecture': '讲座',

  // Dictation
  'Lecture Dictation': '讲座听写',
  'Transcribe a lecture, then type each sentence. Missed words go to your wordbook with the original sentence.':
    '先把讲座转成文字，再逐句听写。错词会连同原句一起进入词书。',
  'Add a lecture': '添加讲座',
  'Title (optional)': '标题（可选）',
  'YouTube URL': 'YouTube 链接',
  'Transcribe URL': '转写链接',
  'Upload audio': '上传音频',
  'Working…': '处理中…',
  'Needs a Whisper key in .env. YouTube also needs yt-dlp + ffmpeg installed.':
    '需要在 .env 配置 Whisper 密钥；YouTube 还需安装 yt-dlp 与 ffmpeg。',
  'YouTube transcription is unavailable here: install yt-dlp and ffmpeg, then restart the server.':
    '此环境无法进行 YouTube 转写：请安装 yt-dlp 与 ffmpeg 后重启服务。',
  'Rename': '重命名',
  'Delete': '删除',
  'Save': '保存',
  'Cancel': '取消',
  'Dictation complete': '听写完成',
  'Back to lectures': '返回讲座列表',
  '▶ Play segment (Alt+R)': '▶ 播放本句 (Alt+R)',
  'Playing…': '播放中…',
  'The original audio is unavailable, so your browser reads this sentence aloud instead.':
    '原音频不可用，改由浏览器语音合成朗读本句。',
  'Speed': '速度',
  'Type what you hear, then Ctrl+Enter to check': '打出你听到的内容，按 Ctrl+Enter 检查',
  'Check (Ctrl+Enter)': '检查 (Ctrl+Enter)',
  'Next sentence': '下一句',
  'Finish': '完成',
  'Transcript: ': '原文：',
  '← Lectures': '← 讲座列表',
  'segments': '句',
  'No lectures yet': '还没有讲座',
  'Upload an audio file or paste a YouTube link above to create your first dictation lecture.':
    '在上方上传音频或粘贴 YouTube 链接，创建你的第一个听写讲座。',

  // Reading
  'Paste a paper excerpt → annotated terms and hard sentences → push terms into SRS.':
    '粘贴论文段落 → 标注术语与难句 → 一键推入复习。',
  'Paper excerpt': '论文段落',
  'Paste one or two paragraphs from a CS paper…': '粘贴计算机论文中的一两段…',
  'Ctrl+Enter to annotate': 'Ctrl+Enter 开始标注',
  'Annotate': '标注',
  'Annotating…': '标注中…',
  'Summary': '摘要',
  'Terms': '术语',
  'Hard sentences': '难句',
  'Push all to SRS': '全部推入复习',
  'Pushing…': '推入中…',
  '✓ In SRS': '✓ 已入复习',
  'Already in decks': '已在词库中',
  '+ SRS': '+ 复习',
  'No terms were annotated for this excerpt.': '这段文字没有标注出术语。',
  'No hard sentences flagged.': '没有标记出难句。',
  'Parse: ': '句法分析：',
  'Plain English: ': '通俗解释：',
  'Nothing annotated yet': '还没有标注内容',
  'Paste an excerpt above and press Annotate. Terms can be pushed into your SRS deck with one click.':
    '在上方粘贴段落并点击标注，术语可一键推入复习词库。',

  // Speaking
  'Speaking Tutor': '口语导师',
  'Role-play a tutorial, lab presentation or IELTS test. Afterwards, get 5 phrases you should have used.':
    '角色扮演辅导课、实验汇报或雅思考试，结束后获得 5 个你本该用到的短语。',
  'Persona': '对方角色',
  'Scenario': '场景',
  'Tutorial discussion': '辅导课讨论',
  'Lab presentation': '实验汇报',
  'IELTS speaking': '雅思口语',
  'Custom scenario…': '自定义场景…',
  'Start role-play': '开始角色扮演',
  'End session': '结束会话',
  'Send': '发送',
  'New session': '新会话',
  '5 phrases you should have used': '5 个你本该用到的短语',
  'Push all to wordbook': '全部存入词书',
  '+ Wordbook': '+ 词书',
  '✓ Saved': '✓ 已保存',
  'Already saved': '已保存过',
  'No phrases extracted (check your AI configuration).': '没有提取到短语（请检查 AI 配置）。',
  'Waiting for your partner to open…': '等待对方开场…',
  'Speak your turn… (Enter to send, Shift+Enter for a new line)': '说你的回合…（回车发送，Shift+回车换行）',

  // Writing
  'Writing Coach': '写作教练',
  'Rewrite an assignment paragraph: grammar, academic tone, collocations — meaning preserved, every change explained.':
    '改写作业段落：语法、学术语气、词语搭配——保留原意，逐处解释修改。',
  'Your paragraph': '你的段落',
  'Paste a paragraph from your assignment…': '粘贴作业中的一段…',
  'Ctrl+Enter to coach · no new claims or citations will be added': 'Ctrl+Enter 开始批改 · 不会添加新论断或引用',
  'Coach my writing': '批改我的写作',
  'Coaching…': '批改中…',
  'Corrected paragraph': '修改后的段落',
  'Copy': '复制',
  'Your original (changed spans highlighted)': '你的原文（修改处已高亮）',
  'Changes': '修改明细',
  'No changes needed — your paragraph is already solid.': '无需修改——你的段落已经很好。',
  'Nothing coached yet': '还没有批改内容',
  'Paste a paragraph above. You get a corrected version plus a before/after explanation for every change.':
    '在上方粘贴段落，获得修改版以及每处修改的前后对照解释。',
  'grammar': '语法',
  'tone': '语气',
  'collocation': '搭配',
  'clarity': '清晰度',

  // Shortcuts & hotkeys
  'Keyboard shortcuts': '键盘快捷键',
  'Global': '全局',
  'toggle this help': '开关本帮助',
  'close overlays': '关闭浮层',
  'submit / continue': '提交 / 继续',
  'submit word / continue': '提交单词 / 继续',
  'reveal answer': '显示答案',
  'skip word': '跳过单词',
  'replay pronunciation anytime': '随时重播发音',
  'replay pronunciation (input not focused)': '重播发音（输入框未聚焦时）',
  'replay pronunciation': '重播发音',
  'check sentence / next': '检查句子 / 下一句',
  'replay segment anytime': '随时重播本句',
  'replay segment (input not focused)': '重播本句（输入框未聚焦时）',
  'reveal card': '揭示卡片',
  'rate: again / hard / good / easy': '评分：重来 / 困难 / 良好 / 简单',
  'annotate excerpt': '标注段落',
  'send your turn': '发送你的回合',
  'new line': '换行',
  'coach paragraph': '批改段落',

  // Backup
  'Backup & restore': '备份与恢复',
  'Full JSON export of your own cards, progress, sessions, attempts, lectures and settings. Restoring replaces your own data only; shared decks and other accounts are untouched.':
    '以 JSON 导出你自己的卡片、进度、会话、尝试、讲座与设置。恢复只替换你自己的数据，共享词库与其他账号不受影响。',
  'Export all data (JSON)': '导出全部数据 (JSON)',
  'Import backup…': '导入备份…',

  // Accounts
  'Sign in': '登录',
  'Create an account': '注册账号',
  'Username': '用户名',
  'Password': '密码',
  'Sign out': '退出',
  'Your progress is stored per account.': '学习进度按账号保存。',
  'Need an account? Register': '没有账号？去注册',
  'Already registered? Sign in': '已有账号？去登录',
  'Checking sign-in…': '正在检查登录状态…',
  'Sign-in failed.': '登录失败。',
  'Could not sign out. Check your connection and try again.': '退出失败，请检查网络后重试。',
  'Signed out, but cached data could not be cleared on this device.': '已退出，但本设备上的缓存数据没能清掉。',
  'Cached data from the previous account could not be cleared on this device.': '上一个账号的缓存数据没能清掉。',

  // Server messages shown in toasts
  'Built-in deck cards are read-only.': '内置词卡的卡片是只读的。',
  'Built-in deck cards cannot be deleted.': '内置词卡的卡片不能删除。',
  'Daily AI limit reached (20 per day). Try again tomorrow.': '今天的 AI 额度已用完（每天 20 次），明天再试。',
  'Daily transcription limit reached (5 per day). Try again tomorrow.': '今天的转写额度已用完（每天 5 次），明天再试。',
};

interface I18nValue {
  mode: LangMode;
  toggle: () => void;
  /** English label with a Chinese annotation in bilingual mode. */
  t: (en: string) => string;
}

const I18nContext = createContext<I18nValue>({ mode: 'en', toggle: () => {}, t: (en) => en });

export function LangProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<LangMode>('bi');

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'bi') setMode(saved);
  }, []);

  function toggle() {
    setMode((m) => {
      const next = m === 'bi' ? 'en' : 'bi';
      localStorage.setItem(STORAGE_KEY, next);
      return next;
    });
  }

  const t = (en: string) => (mode === 'bi' && ZH[en] ? `${en}（${ZH[en]}）` : en);

  return <I18nContext.Provider value={{ mode, toggle, t }}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}

/** English text with the Chinese translation on a second line (for descriptions). */
export function Bi({ en }: { en: string }) {
  const { mode } = useI18n();
  const zh = ZH[en];
  return (
    <span>
      {en}
      {mode === 'bi' && zh ? <span className="mt-0.5 block text-xs font-normal text-zinc-500">{zh}</span> : null}
    </span>
  );
}