'use strict';

// 版本规范：小迭代 1.1、1.2、1.3；大改版 2.1、2.2
const APP_VERSION = '2.07';
const PAGE_STORAGE_KEY = 'fitlog-current-page';

const DB_NAME = 'fitlog-db';
const DB_VERSION = 4;
const STORES = ['exercises', 'plans', 'sessions', 'meta', 'bodyStats', 'moodNotes'];
const DEFAULT_CATEGORIES = ['臀腿', '腰腹', '胸', '背', '肩', '手臂', '核心', '臀部', '腿部', '全身', '其他'];

// 阶段默认配色：呼气红 / 保持停顿黄 / 吸气绿（均可在编辑器里自定义）
const PHASE_COLOR = { exhale: '#ef4444', hold: '#f59e0b', inhale: '#22c55e', other: '#3b82f6' };
// 节拍配色：呼气/发力=红，保持/停顿=黄，吸气/还原=绿；节拍描述统一用一个字
const BEAT_COLOR = { e: '#ef4444', h: '#f59e0b', i: '#22c55e' };
// v1.75（问题249）：节拍秒数支持 0.5 步进（开合步等快节奏动作不必被迫用整秒）
function clampSeconds(raw, min, max, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  const stepped = Math.round(n * 2) / 2;
  return Math.min(max, Math.max(min, stepped));
}
const beat = (label, seconds, tone) => ({ label, seconds, color: BEAT_COLOR[tone], voice: label });
// v1.64（问题216）：节拍颜色库统一为默认动作的红/黄/绿三色，自建动作只能从这三色里选，
// 与默认动作色号完全一致；旧数据里不在色库的颜色（如老蓝色）统一归到红色。
const TEMPO_PALETTE = [
  { color: BEAT_COLOR.e, label: '红' },
  { color: BEAT_COLOR.h, label: '黄' },
  { color: BEAT_COLOR.i, label: '绿' }
];
function tempoPaletteColor(raw) {
  const s = String(raw || '').toLowerCase();
  return TEMPO_PALETTE.find(p => p.color === s)?.color || TEMPO_PALETTE[0].color;
}

// ===== 节拍模板：按默认动作分类，描述文字统一单字 =====
const TEMPO_PRESETS = {
  pushup:    { group: '推撑类', label: '俯卧撑', phases: [beat('下', 3, 'i'), beat('停', 1, 'h'), beat('撑', 1, 'e')] },
  incline:   { group: '推撑类', label: '上斜/跪姿俯卧撑', phases: [beat('下', 3, 'i'), beat('停', 1, 'h'), beat('撑', 1, 'e')] },
  narrow:    { group: '推撑类', label: '窄距/钻石俯卧撑', phases: [beat('下', 3, 'i'), beat('停', 1, 'h'), beat('撑', 1, 'e')] },
  squat:     { group: '蹲腿类', label: '深蹲/弓步蹲', phases: [beat('蹲', 3, 'i'), beat('停', 1, 'h'), beat('起', 2, 'e')] },
  wall:      { group: '蹲腿类', label: '靠墙静蹲/提踵', phases: [beat('稳', 4, 'h'), beat('吸', 3, 'i'), beat('呼', 3, 'e')] },
  sidekick:  { group: '蹲腿类', label: '侧踢腿', phases: [beat('踢', 1, 'e'), beat('停', 1, 'h'), beat('回', 2, 'i')] },
  glute:     { group: '臀髋类', label: '臀桥/顶髋', phases: [beat('顶', 2, 'e'), beat('停', 2, 'h'), beat('落', 3, 'i')] },
  kickback:  { group: '臀髋类', label: '后踢腿/弹力带后踢', phases: [beat('踢', 1, 'e'), beat('停', 2, 'h'), beat('回', 3, 'i')] },
  row:       { group: '拉背类', label: '弹力带划船/面拉', phases: [beat('拉', 2, 'e'), beat('停', 1, 'h'), beat('放', 3, 'i')] },
  fly:       { group: '拉背类', label: '弹力带夹胸', phases: [beat('夹', 2, 'e'), beat('停', 1, 'h'), beat('放', 3, 'i')] },
  plank:     { group: '核心类', label: '平板支撑', phases: [beat('稳', 4, 'h'), beat('吸', 3, 'i'), beat('呼', 3, 'e')] },
  crunch:    { group: '核心类', label: '卷腹/死虫/鸟狗', phases: [beat('收', 2, 'e'), beat('停', 1, 'h'), beat('放', 2, 'i')] },
  cardio:    { group: '有氧类', label: '高抬腿/开合步', phases: [beat('抬', 1, 'e'), beat('落', 1, 'i'), beat('停', 1, 'h')] },
  stretch:   { group: '拉伸类', label: '静态拉伸', phases: [beat('展', 3, 'e'), beat('停', 8, 'h'), beat('收', 3, 'i')] }
};

// ===== 63 个居家/宾馆默认动作包（v1.18 新增，v1.26 调整，v1.36 按课表原名补齐）=====

const DEFAULT_ACTION_PACK = [
  // —— 首选四项（固定置顶）——
  { name:'标准俯卧撑', muscle:'胸', type:'reps', notes:'双手略宽于肩，身体成线，屈肘下沉再推起。', cue:'收腹夹臀，别塌腰', target:12, tempoPhases:[beat('下',3,'i'),beat('停',1,'h'),beat('撑',1,'e')] },
  { name:'深蹲', muscle:'腿部', type:'reps', notes:'双脚与肩同宽，膝对脚尖，臀后坐下蹲至大腿近水平。', cue:'膝盖外顶，别内扣', target:15, tempoPhases:[beat('蹲',3,'i'),beat('停',1,'h'),beat('起',2,'e')] },
  { name:'平板支撑', muscle:'核心', type:'time', notes:'肘撑地，身体成直线，收腹夹臀，均匀呼吸。', cue:'收腹夹臀，腰别塌', target:40, tempoPhases:[beat('稳',4,'h'),beat('吸',3,'i'),beat('呼',3,'e')] },
  { name:'臀桥', muscle:'臀部', type:'reps', notes:'仰卧屈膝，脚跟发力顶髋，顶峰夹臀停一秒再落。', cue:'顶髋夹臀，别用腰', target:15, tempoPhases:[beat('顶',2,'e'),beat('停',2,'h'),beat('落',3,'i')] },
  // —— 俯卧撑系列 ——
  { name:'上斜俯卧撑', muscle:'胸', type:'reps', notes:'手扶稳固支撑，身体成直线，屈肘下沉再推起。', cue:'身体成线，支撑要稳', target:12, tempoPhases:[beat('下',3,'i'),beat('停',1,'h'),beat('撑',1,'e')] },
  { name:'跪姿俯卧撑', muscle:'胸', type:'reps', notes:'跪姿撑地，身体成线，胸口下沉至接近地面。', cue:'手腕垫好，身成线', target:12, tempoPhases:[beat('下',3,'i'),beat('停',1,'h'),beat('撑',1,'e')] },
  { name:'宽距俯卧撑', muscle:'胸', type:'reps', notes:'双手加宽，屈肘外展下沉，胸外侧发力推起。', cue:'肩痛就跳过', target:12, tempoPhases:[beat('下',3,'i'),beat('停',1,'h'),beat('撑',1,'e')] },
  { name:'窄距俯卧撑', muscle:'手臂', type:'reps', notes:'双手窄于肩，肘贴身体下沉，三头肌发力推起。', cue:'手腕立直，别塌', target:12, tempoPhases:[beat('下',3,'i'),beat('停',1,'h'),beat('撑',1,'e')] },
  { name:'钻石俯卧撑', muscle:'手臂', type:'reps', notes:'双手成菱形，肘贴身下沉，靠三头肌推起。', cue:'硬地别做', target:12, tempoPhases:[beat('下',3,'i'),beat('停',1,'h'),beat('撑',1,'e')] },
  { name:'下斜俯卧撑', muscle:'胸', type:'reps', notes:'脚垫高，身体成线，屈肘下沉再推起。', cue:'确认家具稳，再上脚', target:12, tempoPhases:[beat('下',3,'i'),beat('停',1,'h'),beat('撑',1,'e')] },
  // —— 腿臀基础 ——
  { name:'靠墙静蹲', muscle:'腿部', type:'time', notes:'背贴墙，膝约九十度，腰背贴紧，均匀呼吸勿憋气。', cue:'重心在后，膝别超脚尖', target:40, tempoPhases:[beat('稳',4,'h'),beat('吸',3,'i'),beat('呼',3,'e')] },
  { name:'马步', muscle:'腿部', type:'time', sets:1, restSeconds:40, notes:'双脚分开略宽于肩，屈膝下蹲，膝对脚尖，腰背挺直保持。', cue:'腰背挺直，膝别内扣', target:300, tempoPhases:[beat('稳',5,'h'),beat('吸',3,'i'),beat('呼',3,'e')] },
  { name:'弓步蹲（原地分腿蹲）', muscle:'腿部', type:'side', leftRight:true, notes:'前后脚站定，只上下沉，前膝对脚尖，重心居中。', cue:'重心居中，别前后晃', target:12, tempoPhases:[beat('蹲',3,'i'),beat('停',1,'h'),beat('起',2,'e')] },
  { name:'单腿臀桥', muscle:'臀部', type:'side', leftRight:true, notes:'单腿撑地顶髋，骨盆保持水平，勿向一侧倾斜。', cue:'骨盆摆正，别歪', target:12, tempoPhases:[beat('顶',2,'e'),beat('停',2,'h'),beat('落',3,'i')] },
  { name:'臀桥交替抬腿', muscle:'臀部', type:'reps', notes:'臀桥顶峰稳住，交替轻抬一腿，骨盆不晃。', cue:'慢点别晃', target:12, tempoPhases:[beat('顶',2,'e'),beat('抬',2,'h'),beat('换',2,'h'),beat('落',2,'i')] },
  { name:'提踵', muscle:'腿部', type:'reps', notes:'扶稳支撑，踮脚至最高停一秒，再缓慢落下。', cue:'别借惯性弹', target:15, tempoPhases:[beat('踮',2,'e'),beat('停',1,'h'),beat('落',2,'i')] },
  { name:'站姿后踢腿', muscle:'臀部', type:'side', leftRight:true, notes:'扶椅背，腿向后伸直踢起，顶峰夹臀不甩腿。', cue:'夹臀发力，别甩腰', target:12, tempoPhases:[beat('踢',1,'e'),beat('停',2,'h'),beat('回',2,'i')] },
  { name:'蚌式开合', muscle:'臀部', type:'side', leftRight:true, notes:'侧卧屈膝，双脚并拢，膝盖缓慢开合，感受臀侧发力。', cue:'脚并拢，膝开合', target:15, tempoPhases:[beat('开',2,'e'),beat('停',1,'h'),beat('合',2,'i')] },
  { name:'侧卧抬腿', muscle:'臀部', type:'side', leftRight:true, notes:'侧卧，上腿伸直向上抬，脚尖略下压，慢起慢落。', cue:'腿往正上抬，别后甩', target:15, tempoPhases:[beat('抬',2,'e'),beat('停',1,'h'),beat('落',2,'i')] },
  { name:'站姿侧踢腿', muscle:'腿部', type:'side', leftRight:true, notes:'扶椅背，腿向侧面抬起，控制速度不借惯性。', cue:'慢起慢落，别甩', target:12, tempoPhases:[beat('踢',1,'e'),beat('停',1,'h'),beat('回',2,'i')] },
  { name:'螃蟹步', muscle:'臀部', type:'reps', notes:'半蹲屈膝，横向迈步，膝盖对脚尖，臀侧持续紧张。', cue:'半蹲稳住，别塌腰', target:12, tempoPhases:[beat('迈',2,'e'),beat('停',1,'h'),beat('收',2,'i')] },
  { name:'徒手罗马尼亚硬拉／早安式', muscle:'臀腿', type:'reps', notes:'膝微屈，臀部后移，背挺直，感受大腿后侧拉伸。', cue:'背挺直，臀后推', target:12, tempoPhases:[beat('俯',3,'i'),beat('停',1,'h'),beat('起',2,'e')] },
  // —— 弹力带动作 ——
  { name:'弹力带硬拉', muscle:'臀腿', type:'reps', notes:'踩住弹力带，屈髋后移，背挺直拉起再缓慢放下。', cue:'背挺直，臀后移', target:12, tempoPhases:[beat('拉',2,'e'),beat('停',1,'h'),beat('放',3,'i')] },
  { name:'弹力带侧踢', muscle:'腿部', type:'side', leftRight:true, notes:'弹力带套膝上方，侧身站稳，腿向侧面抬起后缓慢回收。', cue:'控制速度，别借力', target:12, tempoPhases:[beat('踢',1,'e'),beat('停',1,'h'),beat('回',2,'i')] },
  { name:'弹力带后踢', muscle:'臀部', type:'side', leftRight:true, notes:'弹力带套膝上方，腿向后伸直踢起，顶峰夹臀再回收。', cue:'夹臀后踢，别甩腰', target:12, tempoPhases:[beat('踢',1,'e'),beat('停',2,'h'),beat('回',3,'i')] },
  { name:'弹力带水平夹胸', muscle:'胸', type:'reps', notes:'弹力带绕背后，双臂前平举向胸前水平夹合，缓慢回放。', cue:'微屈肘，胸发力', target:12, tempoPhases:[beat('夹',2,'e'),beat('停',1,'h'),beat('放',3,'i')] },
  { name:'弹力带上斜夹胸', muscle:'胸', type:'reps', notes:'弹力带固定低位，双臂由下向上斜夹，感受上胸发力。', cue:'向上斜夹，别耸肩', target:12, tempoPhases:[beat('夹',2,'e'),beat('停',1,'h'),beat('放',3,'i')] },
  { name:'弹力带下斜夹胸', muscle:'胸', type:'reps', notes:'弹力带固定高位，双臂由上向下斜夹，感受下胸发力。', cue:'向下斜夹，别耸肩', target:12, tempoPhases:[beat('夹',2,'e'),beat('停',1,'h'),beat('放',3,'i')] },
  { name:'弹力带划船', muscle:'背', type:'reps', notes:'踩住弹力带，屈髋前倾，肘向后拉夹肩胛。', cue:'肩下沉，肘后拉', target:12, tempoPhases:[beat('拉',2,'e'),beat('停',1,'h'),beat('放',3,'i')] },
  { name:'面拉', muscle:'背', type:'reps', notes:'弹力带固定眼前高度，肘外展向面部方向拉。', cue:'肘打开，拉向脸', target:15, tempoPhases:[beat('拉',2,'e'),beat('停',1,'h'),beat('放',2,'i')] },
  { name:'毛巾门框划船', muscle:'背', type:'reps', notes:'毛巾固定门把，身体后倾，肘向后拉夹背。', cue:'先确认门稳', target:12, tempoPhases:[beat('拉',2,'e'),beat('停',1,'h'),beat('放',3,'i')] },
  { name:'俯卧 Y-T-W', muscle:'背', type:'reps', notes:'俯身，双臂依次摆成 Y、T、W 形，收紧上背。', cue:'肩胛夹紧，别耸肩', target:12, tempoPhases:[beat('展',2,'e'),beat('停',1,'h'),beat('收',2,'i')] },
  { name:'超人式', muscle:'背', type:'reps', notes:'俯卧，手脚同时抬起，顶峰停两秒再落下。', cue:'慢起慢落，别弹', target:12, tempoPhases:[beat('抬',2,'e'),beat('停',2,'h'),beat('落',2,'i')] },
  // —— 核心腰腹 ——
  { name:'侧平板支撑', muscle:'核心', type:'side', leftRight:true, notes:'侧身肘撑，髋部抬起成直线，不前后倒。', cue:'髋顶起来，别下沉', target:3, tempoPhases:[beat('稳',4,'h'),beat('吸',3,'i'),beat('呼',3,'e')] },
  { name:'死虫式', muscle:'核心', type:'reps', notes:'仰卧，对侧手脚缓慢伸展，腰部始终贴地。', cue:'腰贴地，慢伸', target:12, tempoPhases:[beat('伸',2,'i'),beat('停',1,'h'),beat('收',2,'e')] },
  { name:'鸟狗式', muscle:'核心', type:'reps', notes:'四点跪姿，对侧手脚伸展，骨盆不晃。', cue:'骨盆摆正，别晃', target:12, tempoPhases:[beat('伸',2,'i'),beat('停',1,'h'),beat('收',2,'e')] },
  { name:'卷腹', muscle:'腰腹', type:'reps', notes:'仰卧屈膝，上背卷起，下巴不贴胸，慢起慢落。', cue:'下巴留空，别拽脖', target:15, tempoPhases:[beat('卷',2,'e'),beat('停',1,'h'),beat('落',2,'i')] },
  { name:'反向卷腹', muscle:'腰腹', type:'reps', notes:'仰卧屈膝，卷骨盆带下背离地，缓慢落下。', cue:'别用惯性', target:12, tempoPhases:[beat('卷',2,'e'),beat('停',1,'h'),beat('落',2,'i')] },
  { name:'仰卧举腿', muscle:'腰腹', type:'reps', notes:'仰卧，双腿伸直缓慢抬起再落下，下背贴地。', cue:'腰贴地，拱了就停', target:12, tempoPhases:[beat('举',2,'e'),beat('停',1,'h'),beat('落',3,'i')] },
  // —— 有氧与拉伸 ——
  { name:'登山跑（慢速版）', muscle:'全身', type:'time', notes:'俯撑，手脚交替轻点地，放慢速度保持节奏。', cue:'脚尖轻点，别砸地', target:20, tempoPhases:[beat('点',1,'e'),beat('换',1,'i'),beat('停',1,'h')] },
  { name:'原地高抬腿', muscle:'全身', type:'time', notes:'原地抬腿，前脚掌轻落地，不追求高度。', cue:'前掌落地，要轻', target:20, tempoPhases:[beat('抬',1,'e'),beat('落',1,'i'),beat('停',1,'h')] },
  { name:'开合步', muscle:'全身', type:'time', notes:'原地开合踏步，脚不腾空，手脚协调配合。', cue:'脚别离地', target:20, tempoPhases:[beat('开',1,'e'),beat('合',1,'i'),beat('停',1,'h')] },
  { name:'影子拳击', muscle:'全身', type:'time', notes:'轻步伐出拳组合，保持节奏，注意挥臂空间。', cue:'留空间，轻出拳', target:20, tempoPhases:[beat('出',1,'e'),beat('收',1,'i'),beat('停',1,'h')] },
  { name:'爬楼梯', muscle:'全身', type:'time', notes:'匀速上楼，身体略前倾，下楼坐电梯护膝。', cue:'下楼别跑', target:60, tempoPhases:[beat('上',2,'e'),beat('换',1,'i'),beat('停',1,'h')] },
  { name:'开合跳', muscle:'全身', type:'time', notes:'双脚开合跳，落地屈膝缓冲，节奏均匀。', cue:'落地屈膝，轻落地', target:20, tempoPhases:[beat('跳',1,'e'),beat('停',1,'h'),beat('落',1,'i')] },
  { name:'波比跳', muscle:'全身', type:'time', notes:'下蹲撑地，俯身，起身跳起，连贯完成。', cue:'落地缓冲，量力而行', target:12, tempoPhases:[beat('蹲',1,'i'),beat('撑',1,'h'),beat('跳',1,'e'),beat('起',1,'e')] },
  { name:'猫牛式', muscle:'其他', type:'reps', notes:'四点跪姿，脊柱逐节屈伸，配合呼吸。', cue:'随呼吸，慢慢来', target:12, tempoPhases:[beat('弓',3,'e'),beat('停',1,'h'),beat('塌',3,'i')] },
  { name:'90/90 髋部旋转', muscle:'其他', type:'reps', notes:'坐姿双腿各成九十度，交替转髋，上身稳定。', cue:'上身别晃', target:12, tempoPhases:[beat('转',2,'e'),beat('停',1,'h'),beat('回',2,'i')] },
  { name:'髋屈肌拉伸', muscle:'腿部', type:'side', leftRight:true, notes:'弓步跪姿，前腿屈膝前推，后侧髋有拉伸感。', cue:'收臀前推，停三十秒', target:3, tempoPhases:[beat('推',3,'e'),beat('停',8,'h'),beat('收',3,'i')] },
  { name:'胸大肌门框拉伸', muscle:'胸', type:'side', leftRight:true, notes:'前臂贴门框，身体缓慢前转，胸前有拉伸感。', cue:'肩下沉，身体前转', target:3, tempoPhases:[beat('转',3,'e'),beat('停',8,'h'),beat('收',3,'i')] },
  { name:'婴儿式', muscle:'其他', type:'time', notes:'跪坐前趴，额头贴地，双臂前伸放松。', cue:'随呼吸，放松背', target:30, tempoPhases:[beat('伏',5,'h'),beat('吸',3,'i'),beat('呼',4,'e')] },
  // —— v1.36 新增：按课表原名补齐，不替代、不改名 ——
  { name:'弹力带推胸', muscle:'胸', type:'reps', notes:'弹力带绕背后，双手前推伸直，缓慢回放。', cue:'胸发力，别耸肩', target:15, tempoPhases:[beat('推',2,'e'),beat('停',1,'h'),beat('放',3,'i')] },
  { name:'弹力带夹胸', muscle:'胸', type:'reps', notes:'弹力带绕背后，双臂向胸前夹合，缓慢回放。', cue:'微屈肘，胸发力', target:15, tempoPhases:[beat('夹',2,'e'),beat('停',1,'h'),beat('放',2,'i')] },
  { name:'椅上臂屈伸', muscle:'手臂', type:'reps', notes:'坐椅边缘，双手扶椅面，身体下沉再撑起，腿可负重。', cue:'肩别耸，肘贴身', target:12, tempoPhases:[beat('下',2,'i'),beat('起',2,'e')] },
  { name:'弹力带弯举', muscle:'手臂', type:'reps', notes:'踩住弹力带，双手握带向上弯举，缓慢放下。', cue:'肘不动，别借力', target:15, tempoPhases:[beat('起',2,'e'),beat('放',3,'i')] },
  { name:'弹力带下压', muscle:'手臂', type:'reps', notes:'弹力带固定高处，双手握带向下压直手臂。', cue:'肘贴身，慢下压', target:15, tempoPhases:[beat('压',2,'e'),beat('放',2,'i')] },
  { name:'凯格尔收缩', muscle:'核心', type:'reps', notes:'坐姿或仰卧，收紧盆底肌保持后完全放松，配合呼吸，别憋气。', cue:'收放都要慢，别绷太久', target:10, tempoPhases:[beat('收',5,'e'),beat('放',5,'i')] },
  { name:'负重深蹲', muscle:'腿部', type:'reps', notes:'抱重物于胸前，膝对脚尖下蹲至大腿近水平再站起。', cue:'抱稳重物，膝别内扣', target:15, tempoPhases:[beat('下',3,'i'),beat('停',1,'h'),beat('起',2,'e')] },
  { name:'保加利亚分腿蹲', muscle:'腿部', type:'side', leftRight:true, notes:'后脚垫高，前腿下蹲至大腿近水平，起身不锁膝。', cue:'前膝对脚尖，重心稳', target:10, tempoPhases:[beat('下',3,'i'),beat('停',1,'h'),beat('起',2,'e')] },
  { name:'相扑宽距深蹲', muscle:'腿部', type:'reps', notes:'双脚宽于肩、脚尖外展，捧重物下蹲，膝对脚尖。', cue:'宽距站稳，背挺直', target:15, tempoPhases:[beat('下',3,'i'),beat('停',1,'h'),beat('起',2,'e')] },
  { name:'弹力带侧抬腿', muscle:'腿部', type:'side', leftRight:true, notes:'弹力带套脚踝，侧身站稳，腿向侧面抬起后缓慢回收。', cue:'控制速度，别借力', target:15, tempoPhases:[beat('抬',2,'e'),beat('放',2,'i')] },
  { name:'徒手深蹲', muscle:'腿部', type:'reps', notes:'双脚与肩同宽，膝对脚尖下蹲至大腿近水平，起身站直。', cue:'膝对脚尖，别塌腰', target:15, tempoPhases:[beat('下',3,'i'),beat('停',1,'h'),beat('起',2,'e')] },
  { name:'徒手罗马尼亚硬拉', muscle:'臀腿', type:'reps', notes:'膝微屈，臀部后移，背挺直，感受大腿后侧拉伸后站起。', cue:'背挺直，臀后推', target:12, tempoPhases:[beat('俯',3,'i'),beat('停',1,'h'),beat('起',2,'e')] }
];

// 统一生成默认动作记录：起势缓冲 15 秒、组间休息 40 秒，其余字段按 v1.16 规范
function makePackRecord(s) {
  return {
    id: makeId(),
    name: s.name,
    muscle: s.muscle,
    type: s.type,
    leftRight: Boolean(s.leftRight),
    notes: s.notes,
    cue: s.cue,
    prepSeconds: 15,
    defaultTarget: { sets: s.sets ?? 3, target: s.target, weight: 0, restSeconds: s.restSeconds ?? 40 },
    tempoPhases: s.tempoPhases,
    videoUrl: '',
    videoBlob: null,
    pureVideo: false,
    createdAt: nowIso(),
    builtIn: true
  };
}

// 动作显示排序：内置动作按默认包顺序在前，自建/改名动作按名称排后
const DEFAULT_ACTION_ORDER = new Map(DEFAULT_ACTION_PACK.map((s, i) => [s.name, i]));
function sortExercisesForDisplay(list) {
  return list.slice().sort((a, b) => {
    const ai = a.builtIn && DEFAULT_ACTION_ORDER.has(a.name) ? DEFAULT_ACTION_ORDER.get(a.name) : Number.MAX_SAFE_INTEGER;
    const bi = b.builtIn && DEFAULT_ACTION_ORDER.has(b.name) ? DEFAULT_ACTION_ORDER.get(b.name) : Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
    return a.name.localeCompare(b.name, 'zh-CN');
  });
}

let db;
let currentPage = 'home';
let toastTimer;
let deferredInstallPrompt = null;
let runner = null;
let timerHandle = null;
let startDelayHandle = null; // v1.70（问题237/238）：切界面后延迟 1 秒启动的句柄
let runnerClockTimer = null; // 本次课程累计计时器（含暂停时间）
// v1.70（问题237/238）：取消「延迟1秒启动」，暂停/退出/推进时调用，避免延迟回调残留
function cancelStartDelay() {
  if (startDelayHandle) { clearTimeout(startDelayHandle); startDelayHandle = null; }
  if (runner) runner.startDelayPending = false;
}
// 训练进度快照（同一会话内可恢复）
const RUNNER_SNAPSHOT_KEY = 'fitlog-runner-snapshot';
// 会话标记：进程被杀后 sessionStorage 清空，用于判断是「重新打开」还是「同会话刷新」
const SESSION_FLAG_KEY = 'fitlog-session-active';

// 课程编辑器临时状态
let draftPlanItems = []; // [{ exerciseId, sets, target, restSeconds, weight }] v2.03 新增 weight（kg，0=自重）
// 动作详情弹窗当前状态
let activeDetailExerciseId = null;
let activeDetailTab = 'info';
let activeChartMetric = 'primary';
// 动作表单临时视频 Blob
let savingExercise = false;
let draftExerciseVideoBlob = null;
let draftVideoObjectUrl = null;
let runnerVideoObjectUrl = null;

// v1.61：Service Worker 注册引用与"是否有新版本待更新"标记
let swRegistration = null;
let swUpdateReady = false; // 发现新 sw.js 已安装，等待页面刷新生效
let detailVideoObjectUrl = null;
let wakeLockSentinel = null;
// v1.46：标记本次进入视频阶段是否来自用户手势（点「立即开始」/点视频），
// 自然倒计时结束时为 false，iOS 上保持静音播放，避免被 Safari 自动暂停
let videoEnterFromGesture = false;
// v1.66（问题223/224）：iOS 原生全屏退出时间戳；退出瞬间系统可能触发 visibilitychange，
// 这里用于避免把「刚退出全屏、正在继续播放的视频」误判为切后台而暂停。
let iosVideoFullscreenExitAt = 0;

// 音频与语音状态
let audioCtx = null;
let audioUnlocked = false;
const speechQueue = [];
let isSpeaking = false;
let isLongSpeechPlaying = false;
let speechWatchdog = null;
let speechFinish = null;
let speechKeepAlive = null;
// 播报进度监听：安卓 TTS 的 onend 常不触发，用 speaking 状态兜底，避免播报标志卡死导致报数长期排队
let speechProgressTimer = null;
let speechProgressQuiet = 0;
let speechProgressStartAt = 0;

// 备份提醒（持久化）：记录上次导出 JSON 备份的时间戳
const LAST_BACKUP_KEY = 'fitlog-last-backup-at';
const BACKUP_REMIND_DAYS = 7;
// 首次使用时间（备份提醒7天计时起点）与使用说明展示标记（同一台设备只弹一次）
const FIRST_LAUNCH_KEY = 'fitlog-first-launch-at';
const HELP_SHOWN_KEY = 'fitlog-help-shown';

// 语音音色设置（持久化）
const VOICE_SETTINGS_KEY = 'fitlog-voice-settings';
// mode: full=完整语音 / count=仅报数与关键提示 / beep=仅提示音不说话
const voiceSettings = { mode: 'full', voiceURI: '', pitch: 0.9, rate: 1.0, speechVolume: 1, cueVolume: 1, videoVolume: 1 };
let voicesLoaded = false;

const $ = id => document.getElementById(id);

// 搜索框一键清除按钮：有内容时才显示叉号
function syncSearchClearState(inputId) {
  const input = $(inputId);
  const wrap = input?.closest('.search-with-clear');
  if (wrap && input) wrap.classList.toggle('has-value', Boolean(input.value.trim()));
}
const makeId = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const nowIso = () => new Date().toISOString();
const dateLabel = value => new Date(value).toLocaleString('zh-CN', { year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });
const shortDateLabel = value => {
  const d = new Date(value);
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
};
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const clampInt = (value, min, max, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('当前浏览器不支持 IndexedDB'));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('exercises')) database.createObjectStore('exercises', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('plans')) database.createObjectStore('plans', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('sessions')) database.createObjectStore('sessions', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('meta')) database.createObjectStore('meta', { keyPath: 'key' });
      if (!database.objectStoreNames.contains('bodyStats')) database.createObjectStore('bodyStats', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('moodNotes')) database.createObjectStore('moodNotes', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('数据库打开失败'));
  });
}

function storeRequest(storeName, mode, operation) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let req;
    try { req = operation(store); } catch (error) { reject(error); return; }
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error || new Error('数据库操作失败'));
    tx.onabort = () => reject(tx.error || new Error('数据库操作已取消'));
  });
}

const getAll = name => storeRequest(name, 'readonly', store => store.getAll());
const put = (name, value) => storeRequest(name, 'readwrite', store => store.put(value));
const remove = (name, id) => storeRequest(name, 'readwrite', store => store.delete(id));
const clearStore = name => storeRequest(name, 'readwrite', store => store.clear());

/* ===== 身体数据：主界面卡片、跑步打卡、AI 分享三处共用同一份数据 ===== */
async function getBodyStatsList() {
  const list = await getAll('bodyStats');
  return list.sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt));
}

// 取当前有效值：某一项为空时，继续找上一条非空记录（跑步打卡可能只填体重）
async function getCurrentBody() {
  const list = await getBodyStatsList();
  return {
    height: list.find(r => Number(r.height) > 0)?.height ?? null,
    weight: list.find(r => Number(r.weight) > 0)?.weight ?? null,
    updatedAt: list[0]?.recordedAt || null,
    list
  };
}

async function saveBodyStats({ height, weight, source = 'manual', recordedAt } = {}) {
  const h = Number(height);
  const w = Number(weight);
  if (!Number.isFinite(h) && !Number.isFinite(w)) return null;
  const record = {
    id: makeId(),
    height: Number.isFinite(h) && h > 0 ? h : null,
    weight: Number.isFinite(w) && w > 0 ? w : null,
    source,
    recordedAt: recordedAt || nowIso()
  };
  await put('bodyStats', record);
  return record;
}

/* ===== 本周课表（v1.37：按周起始日期存储，支持历史） ===== */
const WEEKLY_META_KEY = 'weekly-schedule-v136'; // key 保留，结构由 normalize 兼容升级
const WEEK_DAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const WEEK_SLOTS = [
  { key: 'morning', label: '上午' },
  { key: 'afternoon', label: '下午' },
  { key: 'evening', label: '晚上' }
];
let weeklyViewWeekStart = null;
// v1.55（问题191）：当前查看周是否已沿用上周课表；切换到别的周自动取消勾选
let weeklyCopiedFromWeek = null;

function isoDateLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// v1.68（问题235）：打卡/训练记录归属哪一天，优先用保存时记下的「打卡当地日期」localDate，
// 没有该字段的历史数据再回退到按 startedAt 解析。这样跨国旅行时，同一条记录永远算在打卡当天，
// 不随查看时所在时区漂移。
function sessionLocalDate(s) {
  if (!s) return '';
  if (typeof s.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.localDate)) return s.localDate;
  try {
    const d = new Date(s.startedAt);
    return isNaN(d.getTime()) ? '' : isoDateLocal(d);
  } catch (_) { return ''; }
}
function mondayOfDate(date = new Date()) {
  const d = new Date(date);
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return isoDateLocal(d);
}
function addDaysToDate(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return isoDateLocal(d);
}
function shortDate(dateStr) {
  return `${Number(dateStr.slice(5, 7))}/${Number(dateStr.slice(8, 10))}`;
}
function weekLabel(weekStart, currentWeekStart) {
  const end = addDaysToDate(weekStart, 6);
  return `${shortDate(weekStart)}–${shortDate(end)}（${weekStart === currentWeekStart ? '本周' : '历史'}）`;
}
function weekDates(weekStart) {
  return WEEK_DAYS.map((day, i) => ({ day, date: addDaysToDate(weekStart, i) }));
}

// 新结构：{ weeks: { 'YYYY-MM-DD': { cells, updatedAt } }, currentWeekStart }
// 老结构：{ cells, updatedAt } 自动归到 updatedAt 所在周
function normalizeWeeklySchedule(raw) {
  if (!raw || typeof raw !== 'object') return { weeks: {}, currentWeekStart: mondayOfDate() };
  if (raw.weeks && typeof raw.weeks === 'object') {
    const weeks = {};
    Object.entries(raw.weeks).forEach(([key, val]) => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(key) && val && typeof val.cells === 'object') {
        weeks[key] = { cells: { ...val.cells }, updatedAt: val.updatedAt || null };
      }
    });
    const current = /^\d{4}-\d{2}-\d{2}$/.test(raw.currentWeekStart || '') ? raw.currentWeekStart : mondayOfDate();
    return { weeks, currentWeekStart: current };
  }
  if (raw.cells && typeof raw.cells === 'object') {
    const ws = mondayOfDate(raw.updatedAt ? new Date(raw.updatedAt) : new Date());
    return { weeks: { [ws]: { cells: { ...raw.cells }, updatedAt: raw.updatedAt || null } }, currentWeekStart: ws };
  }
  return { weeks: {}, currentWeekStart: mondayOfDate() };
}

async function getWeeklySchedule() {
  const list = await getAll('meta');
  const found = list.find(m => m.key === WEEKLY_META_KEY);
  const schedule = normalizeWeeklySchedule(found?.value);
  // v1.67（问题227）：当前周不再固定停在首次创建那一周，改为始终跟随真实日期。
  // mondayOfDate() 每周一变化后自动写回，点「本周」与进入课表都会落到新的一周。
  const todayMonday = mondayOfDate();
  if (schedule.currentWeekStart !== todayMonday) {
    schedule.currentWeekStart = todayMonday;
    await saveWeeklySchedule(schedule);
  }
  return schedule;
}

async function saveWeeklySchedule(schedule) {
  const norm = normalizeWeeklySchedule(schedule);
  await put('meta', {
    key: WEEKLY_META_KEY,
    value: { weeks: norm.weeks, currentWeekStart: norm.currentWeekStart, updatedAt: nowIso() }
  });
}

async function ensureWeeklyViewWeek() {
  const schedule = await getWeeklySchedule();
  const current = mondayOfDate();
  if (!weeklyViewWeekStart || !/^\d{4}-\d{2}-\d{2}$/.test(weeklyViewWeekStart)) weeklyViewWeekStart = current;
  else if (!schedule.weeks[weeklyViewWeekStart] && weeklyViewWeekStart !== current) weeklyViewWeekStart = current;
  return weeklyViewWeekStart;
}

async function getWeekCells(weekStart) {
  const schedule = await getWeeklySchedule();
  return schedule.weeks[weekStart]?.cells || {};
}

async function saveWeekCells(weekStart, cells, setCurrent = false) {
  const schedule = await getWeeklySchedule();
  schedule.weeks[weekStart] = { cells: { ...cells }, updatedAt: nowIso() };
  if (setCurrent) schedule.currentWeekStart = weekStart;
  await saveWeeklySchedule(schedule);
}

async function switchWeeklyWeek(weekStart, createIfMissing = false) {
  if (createIfMissing) {
    const schedule = await getWeeklySchedule();
    if (!schedule.weeks[weekStart]) {
      schedule.weeks[weekStart] = { cells: {}, updatedAt: nowIso() };
      await saveWeeklySchedule(schedule);
    }
  }
  weeklyViewWeekStart = weekStart;
  await renderWeeklyTable();
}

// v1.62（问题212-1）：训练反写进课表的课程属于「临时记录」，用 cell.autoPlanIds 单独标记。
// 固定课表 = 文字 + 非临时课程；「用上周课表」只复制固定课表，不把上周的临时反写课程带进来。
function weeklyCellAutoPlanIds(cell) {
  if (!cell) return [];
  const all = weeklyCellPlanIds(cell);
  const auto = Array.isArray(cell.autoPlanIds) ? cell.autoPlanIds : [];
  return [...new Set(auto.filter(id => all.includes(id)))];
}
function weeklyCellFixedPlanIds(cell) {
  const auto = new Set(weeklyCellAutoPlanIds(cell));
  return weeklyCellPlanIds(cell).filter(id => !auto.has(id));
}
function weeklyCellHasFixedContent(cell) {
  if (!cell) return false;
  return Boolean(String(cell.text || '').trim() || weeklyCellFixedPlanIds(cell).length);
}
// 取一个格子的「固定部分」；全是临时反写（且无文字）则返回 null，表示这格不该被复制。
function weeklyCellFixedOnly(cell) {
  if (!cell) return null;
  const text = cell.text || '';
  const ids = weeklyCellFixedPlanIds(cell);
  if (!text && !ids.length) return null;
  return { text, planId: ids[0] || '', planIds: ids };
}

// v1.55（问题191）：沿用上周课表——把「上一周」的固定课表复制到当前查看周。
// 只复制课表格子内容（文字 + 课程列表），不动历史周、课程与训练记录。
// v1.62（问题212-1）：上周的临时反写课程不复制；本周已有的临时反写课程保留。
async function copyLastWeekToCurrent() {
  const target = await ensureWeeklyViewWeek();
  const source = addDaysToDate(target, -7);
  const schedule = await getWeeklySchedule();
  const srcCells = schedule.weeks[source]?.cells || {};
  const fixed = {};
  Object.entries(srcCells).forEach(([k, c]) => {
    const only = weeklyCellFixedOnly(c);
    if (only) fixed[k] = only;
  });
  const filled = Object.keys(fixed);
  if (!filled.length) { showToast('上一周没有可沿用的课表安排'); return false; }
  const curCells = schedule.weeks[target]?.cells || {};
  const hasCurrent = Object.keys(curCells).some(k => weeklyCellHasFixedContent(curCells[k]));
  if (hasCurrent && !confirm(`当前周已有安排，沿用 ${source} 那周会覆盖，是否继续？`)) return false;
  const copied = {};
  filled.forEach(k => { copied[k] = JSON.parse(JSON.stringify(fixed[k])); });
  // 本周已有的临时反写项不属于「固定课表」，沿用上周时不覆盖掉它们
  Object.entries(curCells).forEach(([k, c]) => {
    const autoIds = weeklyCellAutoPlanIds(c);
    if (!autoIds.length) return;
    const base = copied[k] || { text: '', planId: '', planIds: [] };
    const ids = weeklyCellPlanIds(base);
    // 已作为固定课程复制过来的，不再标记为临时（同一门课保留固定身份）
    const nextAuto = autoIds.filter(id => !ids.includes(id));
    const nextIds = [...ids, ...nextAuto];
    const cell = { text: base.text || '', planId: nextIds[0] || '', planIds: nextIds };
    if (nextAuto.length) cell.autoPlanIds = nextAuto;
    copied[k] = cell;
  });
  await saveWeekCells(target, copied);
  weeklyCopiedFromWeek = target;
  return true;
}

const weeklyCellKey = (day, slot) => `${day}-${slot}`;

// v1.60（问题210）：训练完成后自动反写课表——按训练开始时间判定时段（12点前上午 / 12:00–18:59 下午 / 19点起晚上），
// 把课程以「追加」方式写进训练日期所在周、对应星期与时段的格子；格子里已有该课程则不重复；单动作训练不写。
function weeklySlotOfHour(hour) {
  if (hour < 12) return 'morning';
  if (hour < 19) return 'afternoon';
  return 'evening';
}
async function autoWriteSessionToWeekly(session) {
  try {
    const planId = session?.planId;
    if (!planId || String(planId).startsWith('single:')) return false;
    const started = new Date(session.startedAt || Date.now());
    if (isNaN(started.getTime())) return false;
    const day = WEEK_DAYS[(started.getDay() + 6) % 7];
    const slot = weeklySlotOfHour(started.getHours());
    const ws = mondayOfDate(started);
    const schedule = await getWeeklySchedule();
    const cells = { ...(schedule.weeks[ws]?.cells || {}) };
    const key = weeklyCellKey(day, slot);
    const cell = cells[key] || {};
    const ids = weeklyCellPlanIds(cell);
    if (ids.includes(planId)) return false; // 已存在则不重复
    const nextIds = [...ids, planId];
    // v1.62（问题212-1）：反写的课程标记为「临时」，不参与「用上周课表」复制
    const nextAuto = [...new Set([...weeklyCellAutoPlanIds(cell), planId])];
    cells[key] = { text: cell.text || '', planId: nextIds[0], planIds: nextIds, autoPlanIds: nextAuto };
    await saveWeekCells(ws, cells);
    return true;
  } catch (_) {
    return false;
  }
}

// v1.52（问题181）：一个格子可以挂多个课程；planId 保留为第一个，兼容旧数据与导入导出
function weeklyCellPlanIds(cell) {
  if (!cell) return [];
  return [...new Set([
    ...(Array.isArray(cell.planIds) ? cell.planIds : []),
    ...(cell.planId ? [cell.planId] : [])
  ])].filter(Boolean);
}

// 汇总某天所有关联课程覆盖的部位（按动作 muscle 去重）
function weeklyDayMuscles(day, cellMap, planMap, exerciseMap) {
  const parts = new Set();
  for (const slot of WEEK_SLOTS) {
    const cell = cellMap[weeklyCellKey(day, slot.key)];
    for (const planId of weeklyCellPlanIds(cell)) {
      const plan = planMap.get(planId);
      if (!plan) continue;
      for (const item of plan.items || []) {
        const muscle = exerciseMap.get(item.exerciseId)?.muscle;
        if (muscle) parts.add(muscle);
      }
    }
  }
  return [...parts];
}

// v1.40：纯文字格子关键词精确匹配规则
// 命中「模糊词」（如跑团）时不做精确匹配，仍按「当天有运动就算」的粗逻辑
const WEEKLY_TEXT_VAGUE_WORDS = ['跑团'];
function checkinNameOf(s) {
  return [s.planName, s.checkin && s.checkin.name].filter(Boolean).join(' ');
}
const WEEKLY_TEXT_MATCH_RULES = [
  // v1.98（需求301）：文字跑步格只认「人工跑步打卡」——kind==='checkin' 且为跑步打卡；
  // APP 内做的课程（如「跑步热身」，名称含「跑步」但无 kind:'checkin'）不再把跑步格带成已完成。
  // 兼容 v1.67 之前的旧打卡数据：只有 planName='跑步打卡' 而没有 checkinType 也算人工跑步打卡。
  { words: ['跑', 'run', 'jog'], test: s => s.kind === 'checkin' && (s.checkinType === 'run' || checkinNameOf(s).includes('跑步打卡')) },
  { words: ['瑜伽'], test: s => checkinNameOf(s).includes('瑜伽') },
  { words: ['游泳'], test: s => checkinNameOf(s).includes('游泳') },
  { words: ['跳绳'], test: s => checkinNameOf(s).includes('跳绳') },
  { words: ['骑行', '骑车'], test: s => /骑行|骑车/.test(checkinNameOf(s)) },
  { words: ['爬楼'], test: s => checkinNameOf(s).includes('爬楼') }
];
function weeklyTextMatchRule(text) {
  if (!text) return null;
  const lower = String(text).toLowerCase();
  if (WEEKLY_TEXT_VAGUE_WORDS.some(w => lower.includes(w))) return null;
  const rule = WEEKLY_TEXT_MATCH_RULES.find(r => r.words.some(w => lower.includes(w)));
  return rule ? rule.test : null;
}

// 课表格子完成状态：done=已完成（绿勾）/ missed=已过时间未完成（红叉）/ pending=未到时间
// v1.52（问题179 + 181）：
//  - 不再区分上午/下午/晚上，只要同一天做了对应训练就打勾；
//  - 未完成的红叉统一到当天 23:59:59 之后才出现（以前上午格中午就打叉）；
//  - 一个格子可关联多个课程（planIds），任一课程当天完成即算完成。
function weeklyCellDoneState(cell, dateStr, slotKey, sessions) {
  if (!cell || (!cell.planId && !cell.text)) return null;
  let daySessions;
  try {
    daySessions = (sessions || []).filter(s => sessionLocalDate(s) === dateStr); // v1.68（问题235）：优先 localDate
  } catch (_) { daySessions = []; }
  // v1.99（需求302修正）+ v1.100（需求303）+ v2.02：纯文字「休息」格按「同一天、同一时段」单独判定。
  // 时段口径沿用 weeklySlotOfHour：12 点前上午 / 12:00–18:59 下午 / 19 点起晚上；日期优先 localDate。
  // v2.02 拆分判定门槛：
  //  - 该时段已有「已保存」的运动记录（APP 训练结束保存或人工打卡保存，sessions 里才有）→ 立即红叉 ✕，
  //    不必等时段结束；半途退出未保存不会写入 sessions，因此不会误打叉。
  //  - 该时段还没有运动记录 → 必须等该时段结束（上午 12:00、下午 19:00、晚上 23:59:59）才打绿勾 ✓，
  //    未到时段 / 未来日期保持 pending（空标记），保留 v1.100「用上周课表不提前打钩」的机制。
  // 用 !weeklyCellFixedPlanIds(cell).length 兼容「休息格被训练自动反写课程」的情况：
  // 反写的课程是临时 autoPlanIds，不算固定关联课程，仍按休息格判。
  if (String(cell.text || '').trim() === '休息' && !weeklyCellFixedPlanIds(cell).length) {
    const slotHasExercise = daySessions.some(s => {
      const started = new Date(s.startedAt);
      return !isNaN(started.getTime()) && weeklySlotOfHour(started.getHours()) === slotKey;
    });
    if (slotHasExercise) return 'missed';
    const slotEndHour = slotKey === 'morning' ? 12 : (slotKey === 'afternoon' ? 19 : 24);
    const slotEnd = slotEndHour === 24
      ? new Date(`${dateStr}T23:59:59`).getTime()
      : new Date(`${dateStr}T${String(slotEndHour).padStart(2, '0')}:00:00`).getTime();
    return Date.now() < slotEnd ? 'pending' : 'done';
  }
  let done;
  // v1.69（问题236）：只有「固定课程」才按 planId 判定。临时反写课程（autoPlanIds）
  // 不参与整格判定——否则早上训练反写进「跑步」文字格后，整格勾会被改成只认课程 ID，
  // 当天的跑步打卡（没有 planId）就再也勾不上了。
  const fixedIds = weeklyCellFixedPlanIds(cell);
  const autoIds = weeklyCellAutoPlanIds(cell);
  if (fixedIds.length) {
    done = daySessions.some(s => fixedIds.includes(s.planId));
  } else if (autoIds.length && !cell.text) {
    // 无文字、只有临时反写课程：仍按反写课程自己的 planId 判定，不误算成「当天有运动就完成」
    done = daySessions.some(s => autoIds.includes(s.planId));
    } else {
      const textRule = weeklyTextMatchRule(cell.text);
    done = textRule ? daySessions.some(textRule) : daySessions.length > 0;
  }
  if (done) return 'done';
  // v1.52：不再按上午 12 点截止，全天统一当天结束后才判定未完成
  const deadline = new Date(`${dateStr}T23:59:59`).getTime();
  return Date.now() > deadline ? 'missed' : 'pending';
}

// v1.62（问题212-2）：单个课程当天是否完成——同一格里有几门课程就各自打勾，勾打在课程名前面。
// 有任意一次该课程的训练记录即算完成；当天过完后仍没有则显示未完成的红叉。
function weeklyPlanDoneState(planId, dateStr, sessions) {
  if (!planId) return null;
  let matched = false;
  try {
    matched = (sessions || []).some(s =>
      s.planId === planId && sessionLocalDate(s) === dateStr); // v1.68（问题235）：优先 localDate
  } catch (_) { matched = false; }
  if (matched) return 'done';
  const deadline = new Date(`${dateStr}T23:59:59`).getTime();
  return Date.now() > deadline ? 'missed' : 'pending';
}
function weeklyMarkHtml(state) {
  if (state === 'done') return '<span class="weekly-done-mark" title="已完成">✓</span>';
  if (state === 'missed') return '<span class="weekly-missed-mark" title="已过时间未完成">✕</span>';
  return '';
}

/* ===== 课表 CSV 模板 / 导入 / 导出（v1.37） ===== */
const WEEKLY_CSV_TAG = 'FITLOG课表v1';
// v1.86：课程库追加「动作要领」「提醒」两列（放在末尾，老 CSV 仍可导入）
const WEEKLY_COURSE_HEADER = ['课程名', '动作名', '部位', '组数', '每组目标', '目标单位', '组间休息秒', '节奏', '动作要领', '提醒'];
const WEEKLY_CELL_HEADER = ['周起始日期', '星期', '时段', '格子文字', '关联课程名'];
// v1.39：导出的课表 CSV 追加「完成状态」列（导入时解析只取前 5 列，自动忽略此列）
const WEEKLY_CELL_EXPORT_HEADER = [...WEEKLY_CELL_HEADER, '完成状态'];
function weeklyDoneLabel(state) {
  if (state === 'done') return '✓ 已完成';
  if (state === 'missed') return '✕ 已过时间未完成';
  return '未到时间';
}
let weeklyImportParsed = null;

function csvNum(value, fallback, min, max) {
  const n = parseInt(String(value ?? '').trim(), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
function slotKeyFromLabel(raw) {
  const s = String(raw || '').trim();
  if (['上午', '早', '早上', 'morning', 'AM', 'am'].includes(s)) return 'morning';
  if (['下午', '中午', '午', 'afternoon', 'PM', 'pm'].includes(s)) return 'afternoon';
  if (['晚上', '晚', '夜间', 'evening', 'night'].includes(s)) return 'evening';
  if (WEEK_SLOTS.some(slot => slot.key === s)) return s;
  return '';
}
function unitToType(unit) {
  const s = String(unit || '').trim();
  if (s === '秒') return 'time';
  if (s === '每侧' || s === '每侧次' || s === '侧') return 'side';
  if (s === '负重型' || s === 'kg') return 'weight';
  return 'reps';
}
function typeToUnit(type) {
  if (type === 'time') return '秒';
  if (type === 'side') return '每侧';
  return '次';
}
function tempoToString(phases) {
  return (phases || []).map(p => `${p.label || ''}${p.seconds || ''}`).join('');
}

// v1.86：课表 CSV 里的动作名只保留动作本身。若 CSV 误把课程名写在动作后面，导入时去掉；
// 反过来也绝不主动给动作名拼接课程名，避免一个动作在不同课程下出现多个名字。
function normalizeImportedActionName(action, courseName) {
  let name = String(action || '').trim();
  const course = String(courseName || '').trim();
  if (!name || !course) return name;
  for (const suffix of [`（${course}）`, `(${course})`, ` · ${course}`, `·${course}`]) {
    if (name.endsWith(suffix)) {
      const rest = name.slice(0, -suffix.length).trim();
      if (rest) return rest;
    }
  }
  return name;
}

// v1.86：按名字从内置动作包取动作要领/提醒；老 CSV 没有这两列时也能自动补上。
// 顺序：常规默认 → 拉伸 → 腰背（v1.76 合并后去掉后缀的同名）→ 舒缓（带「·舒缓」后缀）
function builtInActionTemplate(name) {
  const target = String(name || '').trim();
  if (!target) return null;
  // 后缀匹配只限对应包：否则「婴儿式·舒缓」会被常规默认里同名的「婴儿式」抢先命中
  const groups = [
    { list: DEFAULT_ACTION_PACK, mode: 'exact' },
    { list: STRETCH_ACTION_PACK_V152, mode: 'exact' },
    { list: BACK_ACTION_PACK_V174, mode: 'back' },
    { list: CALM_ACTION_PACK_V181, mode: 'calm' }
  ];
  for (const g of groups) {
    for (const s of g.list || []) {
      if (s.name === target) return s;
      if (g.mode === 'calm' && `${s.name}${CALM_SUFFIX_V181}` === target) return s;
      if (g.mode === 'back' && s.name.endsWith('·腰背') && s.name.slice(0, -3) === target) return s;
    }
  }
  return null;
}
// v1.70（问题236）：休息绿框显示「即将开始的下一组」次数/节拍，如「12次/组，下3停1上2」。
// 左右切换休息的 pendingAdvance 指向当前动作，即紧接着的右侧一组，取法一致。
function restNextSetSummary() {
  if (!runner) return '';
  const adv = runner.pendingAdvance;
  const idx = adv ? adv.index : runner.index;
  const item = runner.items[idx];
  if (!item) return '';
  const ex = item.exercise;
  const unit = ex && ex.type === 'time' ? '秒' : '次';
  const target = item.target || (ex && ex.defaultTarget && ex.defaultTarget.target) || '';
  if (!target) return '';
  const tempo = tempoToString(ex && ex.tempoPhases);
  // v2.03（需求314）：起势准备与休息预告下一组时一并显示重量（0 显示「自重」）
  // v1.71（需求240）：分隔符由「，」改为「·」，直接显示「12次/组·自重·下3停1撑1」
  return `${target}${unit}/组·${itemWeightLabel(item)}${tempo ? '·' + tempo : ''}`;
}
function defaultTempoForType(type) {
  if (type === 'time') return [beat('稳', 4, 'h'), beat('吸', 3, 'i'), beat('呼', 3, 'e')];
  if (type === 'side') return [beat('起', 2, 'e'), beat('停', 1, 'h'), beat('放', 2, 'i')];
  return [beat('下', 3, 'i'), beat('停', 1, 'h'), beat('起', 2, 'e')];
}
function parseTempo(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const parts = [];
  const re = /([^\d,，;；]+)(\d+)/g;
  let m;
  while ((m = re.exec(text))) {
    const label = m[1].replace(/^慢/, '').replace(/秒$/, '').trim();
    if (!label) continue;
    parts.push({ label, seconds: csvNum(m[2], 3, 1, 60) });
  }
  if (!parts.length) return null;
  return parts.map((p, i) => {
    const label = p.label;
    const next = parts[i + 1]?.label || '';
    const pos = i + 1;
    const total = parts.length;
    let tone;
    if (/吸/.test(label)) tone = 'i';
    else if (/呼/.test(label)) tone = 'e';
    else if (/停|稳|保持|顶峰|静止|撑住/.test(label)) tone = 'h';
    else if (label === '收' && /放/.test(next)) tone = 'e';
    else if (/推|拉|夹|顶|撑|压|起|举|踮|踢|开|展|抬|卷|迈|出|上|收/.test(label)) tone = 'e';
    else if (/下|放|落|回|降|伏|俯|蹲|合|收/.test(label)) tone = 'i';
    else tone = pos === 1 ? 'i' : (pos === total ? 'e' : 'h');
    return beat(label, p.seconds, tone);
  });
}

function parseCsvText(text) {
  const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === ',') { row.push(field); field = ''; continue; }
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    field += ch;
  }
  row.push(field);
  rows.push(row);
  return rows;
}

function parseWeeklyCsv(text) {
  const rows = parseCsvText(text);
  let section = '';
  const courses = [], cells = [], weeks = new Set();
  for (const raw of rows) {
    const r = raw.map(c => String(c ?? '').trim());
    if (!r.some(Boolean)) continue;
    const first = r[0];
    if (first.startsWith('#') || first === WEEKLY_CSV_TAG) continue;
    if (/^\[.*\]$/.test(first)) {
      if (first.includes('课程库')) section = 'course';
      else if (first.includes('周课表')) section = 'cell';
      else section = '';
      continue;
    }
    if (first === '课程名' || first === '周起始日期') continue;
    if (section === 'course') {
      const [name, actionRaw, muscle, sets, target, unit, rest, tempo, notes, cue] = r;
      if (!name || !actionRaw) continue;
      // v1.86：动作名只取动作本身，不拼接课程名；顺带兼容误写在动作后的课程名后缀
      const action = normalizeImportedActionName(actionRaw, name);
      courses.push({
        name, action, muscle: muscle || '其他',
        sets: csvNum(sets, 3, 1, 20),
        target: csvNum(target, 12, 1, 999),
        unit: unit || '次',
        rest: csvNum(rest, 40, 0, 600),
        tempo: tempo || '',
        notes: String(notes || '').trim(),
        cue: String(cue || '').trim()
      });
    } else if (section === 'cell') {
      const [weekStartRaw, day, slotRaw, cellText, planName] = r;
      const slot = slotKeyFromLabel(slotRaw);
      if (!WEEK_DAYS.includes(day) || !slot) continue;
      let ws = String(weekStartRaw || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ws)) {
        const d = new Date(ws);
        ws = Number.isNaN(d.getTime()) ? mondayOfDate() : mondayOfDate(d);
      }
      weeks.add(ws);
      cells.push({ weekStart: ws, day, slot, text: cellText || '', planName: planName || '' });
    }
  }
  return { courses, cells, weeks: [...weeks].sort() };
}

function groupRows(rows, keyFn) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}

function buildWeeklyTemplateCsv() {
  const ws = mondayOfDate();
  const rows = [
    [WEEKLY_CSV_TAG],
    ['# 用法：在【课程库】按行写动作，课程名相同的行会合成一套课程；节奏可留空，如 下3停1起2。'],
    ['# v1.86：动作名只写动作本身（不要带课程名）；末两列可填动作要领与提醒，新增动作会带上，留空则自动取内置同名动作。'],
    ['# 【周课表】每个格子写 星期/时段/文字/关联课程名；周起始日期填周一。改完保存为 CSV UTF-8 再导入。'],
    ['[课程库]'],
    WEEKLY_COURSE_HEADER,
    ['周一胸腹臂', '上斜俯卧撑', '胸', 3, 12, '次', 60, '下3停1起2',
      builtInActionTemplate('上斜俯卧撑')?.notes || '', builtInActionTemplate('上斜俯卧撑')?.cue || ''],
    ['周一胸腹臂', '弹力带弯举', '手臂', 3, 15, '次', 60, '起2放3',
      builtInActionTemplate('弹力带弯举')?.notes || '', builtInActionTemplate('弹力带弯举')?.cue || ''],
    ['周一胸腹臂', '卷腹', '腰腹', 3, 15, '次', 60, '卷2停1落2',
      builtInActionTemplate('卷腹')?.notes || '', builtInActionTemplate('卷腹')?.cue || ''],
    ['跑步热身', '开合步', '全身', 1, 20, '次', 15, '开1合1停1',
      builtInActionTemplate('开合步')?.notes || '', builtInActionTemplate('开合步')?.cue || ''],
    ['[周课表]'],
    WEEKLY_CELL_HEADER,
    [ws, '周一', '下午', '胸腹手臂 + 凯格尔', '周一胸腹臂'],
    [ws, '周一', '晚上', '凯格尔收缩', ''],
    [ws, '周三', '上午', '跑团活动，轻松跑', '']
  ];
  return csvSerialize(rows, true);
}

// weekStart 传值时只导出该周（历史课表用）；不传则导出全部周
async function buildWeeklyCsvState(weekStart = null) {
  const plans = await getAll('plans');
  const exercises = await getAll('exercises');
  const sessions = await getAll('sessions');
  const planMap = new Map(plans.map(p => [p.id, p]));
  const exMap = new Map(exercises.map(e => [e.id, e]));
  const schedule = await getWeeklySchedule();
  const rows = [
    [WEEKLY_CSV_TAG],
    ['# 本文件可直接修改后重新导入 FitLog；课程名相同的行会合成一套课程。末列「完成状态」仅供参考，导入时忽略。'],
    ['[课程库]'],
    WEEKLY_COURSE_HEADER
  ];
  for (const plan of [...plans].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))) {
    for (const item of plan.items || []) {
      const ex = exMap.get(item.exerciseId);
      if (!ex) continue;
      // v1.86：导出带上动作要领与提醒，重新导入时新建动作可原样恢复；老 CSV 仍兼容
      rows.push([
        plan.name, ex.name, ex.muscle || '其他',
        item.sets ?? 3, item.target ?? 12, typeToUnit(ex.type),
        item.restSeconds ?? 40, tempoToString(ex.tempoPhases),
        ex.notes || '', ex.cue || ''
      ]);
    }
  }
  rows.push(['[周课表]'], WEEKLY_CELL_EXPORT_HEADER);
  const weekStarts = weekStart
    ? [weekStart]
    : [...new Set([...Object.keys(schedule.weeks), schedule.currentWeekStart])].sort();
  for (const ws of weekStarts) {
    const cells = schedule.weeks[ws]?.cells || {};
    const dateByDay = Object.fromEntries(weekDates(ws).map(d => [d.day, d.date]));
    for (const day of WEEK_DAYS) {
      for (const slot of WEEK_SLOTS) {
        const cell = cells[weeklyCellKey(day, slot.key)];
        if (!cell || (!cell.text && !weeklyCellPlanIds(cell).length)) continue;
        // v1.52（问题181）：多个课程各导出一行（表头保持原样，模板不变）
        // v1.62（问题212-2）：完成状态按每门课程单独判定，与课表界面逐个勾选一致
        const ids = weeklyCellPlanIds(cell);
        (ids.length ? ids : ['']).forEach((pid, idx) => {
          const state = pid
            ? weeklyPlanDoneState(pid, dateByDay[day], sessions)
            : weeklyCellDoneState(cell, dateByDay[day], slot.key, sessions);
          rows.push([
            ws, day, slot.label, idx === 0 ? (cell.text || '') : '',
            pid ? (planMap.get(pid)?.name || '') : '',
            weeklyDoneLabel(state)
          ]);
        });
      }
    }
  }
  return csvSerialize(rows, true);
}

function downloadWeeklyTemplate() {
  const text = buildWeeklyTemplateCsv();
  const filename = `fitlog-课表模板-${mondayOfDate()}.csv`;
  const csvBlob = makeCsvBlob(text);
  // 模板内容同步可得，零 await；下载延后到分享发出之后
  shareText(text, 'FitLog 课表模板', [{ blob: csvBlob, name: filename }],
    () => downloadFile(filename, csvBlob, 'text/csv;charset=utf-8'));
}

// weekStart 传值时只导出并分享该周（历史课表用）
// 当前周走预加载缓存，点击时零 await
function exportWeeklyCsv(weekStart = null) {
  if (!weekStart && csvShareCache.weekly) {
    const item = csvShareCache.weekly;
    shareText(item.text, 'FitLog 课表（含动作详情与完成状态）', [{ blob: item.blob, name: item.name }],
      () => downloadFile(item.name, item.blob, 'text/csv;charset=utf-8'));
    return;
  }
  // 历史周需异步取数（安卓仍可能受手势限制）
  buildWeeklyCsvState(weekStart).then(text => {
    const filename = `fitlog-课表-${weekStart || mondayOfDate()}.csv`;
    const csvBlob = makeCsvBlob(text);
    shareText(text, 'FitLog 课表（含动作详情与完成状态）', [{ blob: csvBlob, name: filename }],
      () => downloadFile(filename, csvBlob, 'text/csv;charset=utf-8'));
  });
}

async function previewWeeklyImport() {
  const input = $('weeklyImportText');
  const box = $('weeklyImportPreview');
  const btn = $('weeklyImportConfirmBtn');
  if (!input || !box || !btn) return;
  const parsed = parseWeeklyCsv(input.value);
  weeklyImportParsed = parsed;
  const any = parsed.courses.length || parsed.cells.length;
  btn.disabled = !any;
  if (!any) {
    box.innerHTML = '<p class="muted">没有识别到课程或课表格子。请先下载模板，按格式填写后再导入。</p>';
    return;
  }
  const plans = await getAll('plans');
  const exercises = await getAll('exercises');
  const exNames = new Set(exercises.map(e => e.name));
  const names = [...new Set(parsed.courses.map(c => c.name))];
  const actions = [...new Set(parsed.courses.map(c => c.action))];
  const sameNames = names.filter(n => plans.some(p => p.name === n));
  const newActionCount = actions.filter(n => !exNames.has(n)).length;
  const cellCount = parsed.cells.filter(c => c.text || c.planName).length;
  box.innerHTML = `
    <div class="import-preview">
      <div><b>课程</b><span>${names.length} 套 / ${parsed.courses.length} 条动作</span></div>
      <div><b>新动作</b><span>${newActionCount} 个（缺的按原名自建）</span></div>
      <div><b>课表</b><span>${parsed.weeks.length} 周 / ${cellCount} 个格子</span></div>
      <div><b>同名课程</b><span>${sameNames.length ? sameNames.map(escapeHtml).join('、') : '无'}</span></div>
    </div>`;
}

async function applyWeeklyImport() {
  const mode = $('weeklySameNameMode')?.value || 'overwrite';
  const parsed = weeklyImportParsed || parseWeeklyCsv($('weeklyImportText')?.value || '');
  if (!parsed.courses.length && !parsed.cells.length) { showToast('没有可导入的内容'); return; }
  const exercises = await getAll('exercises');
  const plans = await getAll('plans');
  const exByName = new Map(exercises.map(e => [e.name, e]));
  const planByName = new Map(plans.map(p => [p.name, p]));
  const dateSuffix = (parsed.weeks[0] || mondayOfDate()).replace(/-/g, '');

  const actionRows = new Map();
  for (const row of parsed.courses) if (!actionRows.has(row.action)) actionRows.set(row.action, row);
  let newActionCount = 0;
  for (const [name, row] of actionRows) {
    if (exByName.has(name)) continue;
    // v1.60（问题209）：CSV 的「每侧」单位导入为次数型 + 左右分步，不再产生左右侧型
    const importedType = unitToType(row.unit);
    const legacySide = importedType === 'side';
    const type = legacySide ? 'reps' : importedType;
    // v1.86：新动作带上 CSV 里的动作要领/提醒；留空时取内置同名动作模板，老 CSV 也能补上。
    // name 已经是纯动作名（parseWeeklyCsv 里去掉了课程名后缀），这里绝不再拼接课程名。
    const template = builtInActionTemplate(name);
    const ex = {
      id: makeId(), name, muscle: row.muscle || '其他', type,
      leftRight: legacySide,
      notes: row.notes || template?.notes || '',
      cue: row.cue || template?.cue || '',
      prepSeconds: 15,
      defaultTarget: { sets: row.sets, target: row.target, weight: 0, restSeconds: row.rest },
      tempoPhases: parseTempo(row.tempo) || defaultTempoForType(type),
      videoUrl: '', videoBlob: null, pureVideo: false,
      createdAt: nowIso(), builtIn: false
    };
    await put('exercises', ex);
    exByName.set(name, ex);
    newActionCount++;
  }

  const nameToPlanId = new Map();
  let planCount = 0;
  const courseGroups = groupRows(parsed.courses, c => c.name);
  for (const [originalName, rows] of courseGroups) {
    let target = planByName.get(originalName);
    let finalName = originalName;
    if (target && mode === 'rename') {
      finalName = `${originalName}${dateSuffix}`;
      let n = 1;
      while (planByName.has(finalName)) { finalName = `${originalName}${dateSuffix}-${++n}`; }
      target = null;
    }
    const items = rows.map(row => {
      const ex = exByName.get(row.action);
      return ex ? { exerciseId: ex.id, sets: row.sets, target: row.target, restSeconds: row.rest } : null;
    }).filter(Boolean);
    if (!items.length) continue;
    const record = {
      id: target?.id || makeId(),
      name: finalName,
      items,
      createdAt: target?.createdAt || nowIso(),
      updatedAt: nowIso(),
      source: 'import'
    };
    await put('plans', record);
    planByName.set(finalName, record);
    nameToPlanId.set(originalName, record.id);
    if (finalName !== originalName) nameToPlanId.set(finalName, record.id);
    planCount++;
  }

  const schedule = await getWeeklySchedule();
  for (const [ws, rows] of groupRows(parsed.cells, c => c.weekStart)) {
    const cells = {};
    for (const row of rows) {
      const planId = row.planName
        ? (nameToPlanId.get(row.planName) || planByName.get(row.planName)?.id || '')
        : '';
      if (row.text || planId) cells[weeklyCellKey(row.day, row.slot)] = { text: row.text, planId };
    }
    schedule.weeks[ws] = { cells, updatedAt: nowIso() };
  }
  if (parsed.weeks.length) {
    const preferred = parsed.weeks.includes(schedule.currentWeekStart)
      ? schedule.currentWeekStart
      : parsed.weeks[parsed.weeks.length - 1];
    schedule.currentWeekStart = preferred;
    weeklyViewWeekStart = preferred;
  }
  await saveWeeklySchedule(schedule);
  closeDialog('weeklyImportDialog');
  await renderWeeklyTable();
  showToast(`导入完成：${planCount} 套课程、${newActionCount} 个新动作、${parsed.weeks.length} 周课表`);
}

async function renderWeeklyHistory() {
  const box = $('weeklyHistoryList');
  if (!box) return;
  const schedule = await getWeeklySchedule();
  const all = [...new Set([...Object.keys(schedule.weeks), schedule.currentWeekStart])].sort().reverse();
  box.innerHTML = all.map(ws => {
    const count = Object.values(schedule.weeks[ws]?.cells || {}).filter(c => c && (c.text || c.planId)).length;
    const isCurrent = ws === schedule.currentWeekStart;
    return `<div class="history-week-row">
      <div><b>${weekLabel(ws, schedule.currentWeekStart)}</b><small>${ws} · ${count} 个格子</small></div>
      <div class="dialog-actions" style="margin:0">
        <button type="button" class="small-btn" data-history-export="${ws}" title="导出该周课表 CSV 并分享（含完成状态）">导出并分享</button>
        <button type="button" class="small-btn" data-history-view="${ws}">查看</button>
        ${isCurrent ? '' : `<button type="button" class="small-btn danger-text" data-history-delete="${ws}">删除</button>`}
      </div>
    </div>`;
  }).join('');
}

/* ===== 心情 / 训练状态记录 ===== */
const MOOD_EXPORT_KEY = 'fitlog-mood-include-export';

function moodExportIncluded() {
  try { return localStorage.getItem(MOOD_EXPORT_KEY) === '1'; } catch (_) { return false; }
}

function setMoodExportIncluded(enabled) {
  try { localStorage.setItem(MOOD_EXPORT_KEY, enabled ? '1' : '0'); } catch (_) {}
}

async function getMoodNotes() {
  const list = await getAll('moodNotes');
  return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

// 训练完成后记心情时，关联刚保存的那次训练；训练卡片「补记心情」也走这里
let pendingMoodSessionId = null;
let pendingMoodEditId = null;

async function saveMoodNoteFromDialog() {
  const input = $('moodText');
  const content = (input?.value || '').trim();
  if (!content) { showToast('写点内容再保存吧'); return; }
  if (pendingMoodEditId) {
    const existing = (await getAll('moodNotes')).find(n => n.id === pendingMoodEditId);
    if (existing) await put('moodNotes', { ...existing, content, updatedAt: nowIso() });
  } else {
    await put('moodNotes', { id: makeId(), content, createdAt: nowIso(), sessionId: pendingMoodSessionId || null });
  }
  pendingMoodSessionId = null;
  pendingMoodEditId = null;
  input.value = '';
  closeDialog('moodDialog');
  await renderHome();
  if (currentPage === 'history') await renderHistory();
  showToast('已保存');
}

async function renderMoodHistory() {
  const notes = await getMoodNotes();
  const list = $('moodHistoryList');
  if (!list) return;
  list.innerHTML = notes.length
    ? notes.map(n => `<article class="item-card"><div class="session-date">${escapeHtml(dateLabel(n.createdAt))}</div><div class="session-exercises">${escapeHtml(n.content)}</div><div class="card-actions"><button class="small-btn danger-text" data-mood-delete="${escapeHtml(n.id)}">删除</button></div></article>`).join('')
    : '<div class="list-card empty-state">还没有心情记录。</div>';
}

async function openMoodDialog(sessionId = null, editId = null) {
  // 兼容 bindEvents 里把 click 事件当参数传进来的情况（快捷入口）
  const sid = (sessionId && typeof sessionId === 'string') ? sessionId : null;
  const eid = (editId && typeof editId === 'string') ? editId : null;
  pendingMoodSessionId = sid;
  pendingMoodEditId = eid;
  const input = $('moodText');
  if (input) input.value = '';
  if (eid) {
    const existing = (await getAll('moodNotes')).find(n => n.id === eid);
    if (input && existing) input.value = existing.content || '';
  }
  const title = $('moodDialogTitle');
  if (title) title.textContent = sid ? '补记心情' : '心情记录';
  const toggle = $('moodExportToggle');
  if (toggle) toggle.checked = moodExportIncluded();
  openDialog('moodDialog');
}

// 训练卡片补记/修改心情：点按钮时按 sessionId 找已有心情，有则编辑、无则新增
async function openSessionMoodDialog(sessionId) {
  const notes = (await getAll('moodNotes')).filter(n => n.sessionId === sessionId);
  notes.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  await openMoodDialog(sessionId, notes[0]?.id || null);
}

async function exportMoodNotes() {
  const notes = await getMoodNotes();
  if (!notes.length) { showToast('还没有心情记录可导出'); return; }
  // v1.79（需求271）：导出按课程分组——课程名 → 该课动作 → 该课心情，一门课接一门课；独立心情放末尾
  const sessions = await getAll('sessions');
  const sessionById = new Map(sessions.map(s => [s.id, s]));
  const rows = [['类别', '名称/内容', '详情']];

  const moodRowsFor = list => list.forEach(n => {
    rows.push(['心情记录', n.content || '', dateLabel(n.createdAt)]);
  });

  const sortedSessions = [...sessions].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
  sortedSessions.forEach(s => {
    const linked = notes.filter(n => n.sessionId === s.id).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    if (!linked.length) return; // 只导出有关联心情的课程
    const planName = s.planName || (s.kind === 'checkin' ? '运动打卡' : '自由训练');
    rows.push(['课程', planName, dateLabel(s.startedAt)]);
    if (s.kind === 'checkin') {
      const c = s.checkin || {};
      const detail = s.checkinType === 'run'
        ? `跑步 ${fmtPlainNum(c.distanceKm)} 公里`
        : `${fmtPlainNum(c.sets)} 组 × ${fmtPlainNum(c.reps)} 次`;
      rows.push(['动作', s.checkinType === 'run' ? '跑步打卡' : (c.name || '运动打卡'), detail]);
    } else {
      (s.exercises || []).forEach(e => {
        const setCount = (e.sets || []).length;
        rows.push(['动作', e.name || '', `${setCount} 组`]);
      });
    }
    moodRowsFor(linked); // 紧跟这门课动作之后的心情
  });

  // 独立心情（未关联任何训练）
  const orphan = notes.filter(n => !n.sessionId || !sessionById.has(n.sessionId));
  moodRowsFor(orphan);

  downloadFile(`fitlog-mood-${new Date().toISOString().slice(0, 10)}.csv`, '\uFEFF' + csvSerialize(rows), 'text/csv;charset=utf-8');
  showToast('心情记录CSV已导出到下载文件夹');
}

function showToast(message) {
  const toast = $('toast');
  // 原生 dialog 处于浏览器顶层(top layer)，普通 z-index 无法盖住它。
  // 若有打开的弹窗，把提示临时挂到该弹窗内部，确保提示显示在画面最前面。
  const openDialog = document.querySelector('dialog[open]');
  const host = openDialog || document.body;
  if (toast.parentElement !== host) host.appendChild(toast);
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
}

/* ===================== 音频：提示音 + 语音队列 ===================== */
function ensureAudioContext() {
  try {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch (_) {
    return null;
  }
}

function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  ensureAudioContext();
}

function initAudioUnlock() {
  ['touchend', 'click', 'keydown'].forEach(evt => {
    window.addEventListener(evt, unlockAudio, { once: true, passive: evt !== 'keydown' });
  });
}

function playBeep(freq = 880, durationMs = 160, count = 1, gapMs = 200) {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  try {
    for (let i = 0; i < count; i += 1) {
      const start = ctx.currentTime + 0.02 + (i * gapMs) / 1000;
      const end = start + durationMs / 1000;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      // v1.46：提示音音量可调，最高 200%（Web Audio 增益允许超过系统默认上限）
      gain.gain.exponentialRampToValueAtTime(Math.min(0.8, 0.32 * (voiceSettings.cueVolume ?? 1)), start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    }
  } catch (_) {}
}

function playCountCue() { playBeep(1180, 80, 2, 130); }
function playTickCue() { playBeep(880, 90, 1); }
function playRestStartCue() { playBeep(660, 180, 1); }
function playRestTickCue() { playBeep(980, 130, 1); }
function playRestEndCue() { playBeep(1200, 220, 3, 160); }

/* ---------- 语音音色设置 ---------- */
function loadVoiceSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(VOICE_SETTINGS_KEY) || '{}');
    if (saved && typeof saved === 'object') {
      if (['full', 'count', 'beep'].includes(saved.mode)) voiceSettings.mode = saved.mode;
      if (typeof saved.voiceURI === 'string') voiceSettings.voiceURI = saved.voiceURI;
      if (Number.isFinite(saved.pitch)) voiceSettings.pitch = Math.min(2, Math.max(0, saved.pitch));
      if (Number.isFinite(saved.rate)) voiceSettings.rate = Math.min(2, Math.max(0.5, saved.rate));
      if (Number.isFinite(saved.speechVolume)) voiceSettings.speechVolume = Math.min(1, Math.max(0, saved.speechVolume));
      if (Number.isFinite(saved.cueVolume)) voiceSettings.cueVolume = Math.min(2, Math.max(0, saved.cueVolume));
      if (Number.isFinite(saved.videoVolume)) voiceSettings.videoVolume = Math.min(1, Math.max(0, saved.videoVolume));
    }
  } catch (_) {}
}

function saveVoiceSettings() {
  try { localStorage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(voiceSettings)); } catch (_) {}
}

// v1.46：训练中右上角喇叭 → 打开音量设置；同时给设置页提供入口
let volumeReplayFn = null;
function openVolumeDialog(replayFn) {
  volumeReplayFn = typeof replayFn === 'function' ? replayFn : null;
  [['speechVolume', 'speechVolumeVal', voiceSettings.speechVolume],
   ['cueVolume', 'cueVolumeVal', voiceSettings.cueVolume],
   ['videoVolume', 'videoVolumeVal', voiceSettings.videoVolume]].forEach(([id, valId, v]) => {
    const pct = Math.round((v ?? 1) * 100);
    const el = $(id); if (el) el.value = pct;
    const lab = $(valId); if (lab) lab.textContent = `${pct}%`;
  });
  const replayBtn = $('volumeReplayCueBtn');
  if (replayBtn) replayBtn.classList.toggle('hidden', !volumeReplayFn);
  openDialog('volumeDialog');
}
function applyVideoVolume() {
  const v = $('runnerVideo');
  if (v) { try { v.volume = voiceSettings.videoVolume ?? 1; } catch (_) {} }
}

function getAllVoices() {
  if (!('speechSynthesis' in window)) return [];
  try { return window.speechSynthesis.getVoices() || []; } catch (_) { return []; }
}

// 填充"语音音色"下拉：中文声音优先，再列其他可用声音
function refreshVoiceSelect() {
  const sel = $('voiceSelect');
  if (!sel) return;
  const voices = getAllVoices();
  const sorted = voices.slice().sort((a, b) => {
    const ac = isChineseVoice(a) ? 0 : 1;
    const bc = isChineseVoice(b) ? 0 : 1;
    return ac - bc || maleVoiceScore(b) - maleVoiceScore(a);
  });
  const current = voiceSettings.voiceURI;
  sel.innerHTML = `<option value="">自动优选男声${voices.length ? '' : '（系统暂无可用声音）'}</option>`
    + sorted.map(v => {
      const label = `${v.name}${v.localService ? '（本地）' : ''} · ${v.lang}`;
      return `<option value="${escapeHtml(v.voiceURI || v.name)}">${escapeHtml(label)}</option>`;
    }).join('');
  sel.value = current || '';
}

function isChineseVoice(v) {
  return /zh|cmn|Chinese/i.test(v.lang || '') || /中文|普通话|汉语|Chinese/i.test(v.name || '');
}

// 男声优先评分：名字里的男声关键词加分，女声关键词减分，本地语音加分
function maleVoiceScore(v) {
  const name = (v.name || '').toLowerCase();
  const lang = (v.lang || '').toLowerCase();
  let score = 0;
  // 明确的男声标识
  if (/male|男声|男|yunxi|yunyang|yunye|kangkang|kang|xiaoyong|xiaobo|xiaoyu|david|daniel|liang|wei|jun/i.test(name)) score += 100;
  // 常见女声标识，降权
  if (/female|女声|女|tingting|ting|huihui|xiaoxiao|xiaoyi|meijia|samantha|victoria|karen|mo|wei\s*\(|zhiyu/i.test(name)) score -= 60;
  // 本地离线语音更稳定，优先
  if (v.localService) score += 20;
  // 标准中文（大陆）优先
  if (/zh[-_]?cn|cmn[-_]?hans|chinese \(china|普通话/i.test(`${lang} ${name}`)) score += 10;
  return score;
}

function pickPreferredVoice() {
  const voices = getAllVoices();
  if (!voices.length) return null;
  if (voiceSettings.voiceURI) {
    const saved = voices.find(v => v.voiceURI === voiceSettings.voiceURI || v.name === voiceSettings.voiceURI);
    if (saved) return saved;
  }
  const zh = voices.filter(isChineseVoice);
  const pool = zh.length ? zh : voices;
  return pool.slice().sort((a, b) => maleVoiceScore(b) - maleVoiceScore(a))[0] || null;
}

// 把长要领按中文标点拆成短句，降低安卓长文本 TTS 被系统回收的概率
function splitIntoSentences(text) {
  const s = String(text || '').trim();
  if (!s) return [];
  const parts = [];
  let buf = '';
  for (const ch of s) {
    buf += ch;
    if ('。！？!?；;'.includes(ch)) { parts.push(buf.trim()); buf = ''; }
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts.length ? parts : [s];
}

function cancelSpeech() {
  if ('speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch (_) {}
  }
  if (speechWatchdog) clearTimeout(speechWatchdog);
  speechWatchdog = null;
  speechFinish = null;
  if (speechKeepAlive) clearInterval(speechKeepAlive);
  speechKeepAlive = null;
  if (speechProgressTimer) clearInterval(speechProgressTimer);
  speechProgressTimer = null;
  speechProgressQuiet = 0;
  speechQueue.length = 0;
  isSpeaking = false;
  isLongSpeechPlaying = false;
}

// kind: info=长句说明 / count=报数 / key=关键提示
// 保护式队列（方案A）：长句(key/info)正在播时，报数(count)不打断，只入队等长句播完再补播
function speak(text, interrupt = false, kind = 'info') {
  if (!text) return;
  const str = String(text);
  // 语音模式过滤：beep 完全不说话，count 只说报数与关键提示
  if (voiceSettings.mode === 'beep') return;
  if (voiceSettings.mode === 'count' && kind === 'info') return;

  // 长句（动作要领/专属播报）正在播时，报数照常排队但按正常间隔补播，
  // 既不丢数字（不跳号），也不会一次性快速吐出（不连读）。只保留最近 4 个避免严重滞后。
  if (kind === 'count' && isLongSpeechPlaying) {
    speechQueue.push({ text: str, kind });
    trimDeferredCounts();
    return;
  }
  // 长句之间才允许打断旧的；报数永不打断当前播报
  if (interrupt && kind !== 'count') cancelSpeech();
  speechQueue.push({ text: str, kind });
  trimSpeechQueue();
  processSpeechQueue();
}

// 队列过长时优先丢弃最旧的普通说明，其次关键提示，尽量保住报数
function trimSpeechQueue() {
  while (speechQueue.length > 10) {
    let idx = speechQueue.findIndex(q => q.kind === 'info');
    if (idx < 0) idx = speechQueue.findIndex(q => q.kind === 'key');
    if (idx < 0) idx = 0;
    speechQueue.splice(idx, 1);
  }
}

// 播报期间积压的报数只保留「最新一个」：它最接近当前真实进度。
// 播报一结束立刻补报这个数，然后跟上动作节奏——既不连读（无积压串），
// 也不会报出过时的旧数字。重复的旧数直接丢弃。
function trimDeferredCounts() {
  const counts = speechQueue.filter(q => q.kind === 'count');
  if (counts.length > 1) {
    const keep = counts[counts.length - 1];
    let seen = false;
    for (let i = speechQueue.length - 1; i >= 0; i--) {
      if (speechQueue[i].kind !== 'count') continue;
      if (speechQueue[i] === keep && !seen) { seen = true; continue; }
      speechQueue.splice(i, 1);
    }
  }
}

// 用 speaking 状态兜底检测播报是否真的念完：
// 安卓 TTS 的 onend 经常不触发，若只靠 watchdog（最长 30 秒），播报标志会卡死，
// 期间报数一直排队，播报念完后才集中吐出 → 就是「等很久才连读」的根因。
function startSpeechProgressWatch() {
  if (speechProgressTimer) clearInterval(speechProgressTimer);
  speechProgressQuiet = 0;
  speechProgressStartAt = Date.now();
  speechProgressTimer = setInterval(() => {
    // 启动保护期 900ms：安卓 TTS 真正开口前 speaking 会短暂为 false，避免误判念完
    if (Date.now() - speechProgressStartAt < 900) return;
    let active = false;
    try { active = !!(window.speechSynthesis.speaking || window.speechSynthesis.pending); } catch (_) {}
    if (!active) {
      speechProgressQuiet += 1;
      // 连续 ~300ms 空闲即判定本句念完，主动结束，让排队的报数立刻接上
      if (speechProgressQuiet >= 3 && speechFinish) speechFinish();
    } else {
      speechProgressQuiet = 0;
    }
  }, 100);
}

// 报数：提示音始终响（即使静音模式也听得见节奏），语音按模式决定
function speakCount(text) {
  playCountCue();
  speak(text, false, 'count');
}

function processSpeechQueue() {
  if (isSpeaking || speechQueue.length === 0) return;
  if (!('speechSynthesis' in window)) { speechQueue.length = 0; return; }

  const item = speechQueue.shift();
  const text = item.text;
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    if (speechWatchdog) clearTimeout(speechWatchdog);
    speechWatchdog = null;
    if (speechProgressTimer) clearInterval(speechProgressTimer);
    speechProgressTimer = null;
    speechProgressQuiet = 0;
    speechFinish = null;
    isSpeaking = false;
    isLongSpeechPlaying = false;
    if (speechKeepAlive) clearInterval(speechKeepAlive);
    speechKeepAlive = null;
    // 衔接间隔：长句→报数、报数→报数都保持正常报数节奏，数字不挤在一起；
    // 播报期间只留了最新一个报数，所以这里不会有「一串旧数字」连读。
    const nextIsCount = speechQueue.length && speechQueue[0].kind === 'count';
    let gap = 90;
    if (nextIsCount) gap = item.kind === 'count' ? 380 : 220;
    setTimeout(processSpeechQueue, gap);
  };

  let utterance;
  try { utterance = new SpeechSynthesisUtterance(text); } catch (_) { finish(); return; }
  const voice = pickPreferredVoice();
  if (voice) { utterance.voice = voice; utterance.lang = voice.lang || 'zh-CN'; }
  else utterance.lang = 'zh-CN';
  // 报数语速略快，长句保持正常；音调默认压低一点更接近男声
  utterance.rate = voiceSettings.rate * (item.kind === 'count' ? 1.12 : 1);
  utterance.pitch = voiceSettings.pitch;
  utterance.volume = voiceSettings.speechVolume ?? 1;
  utterance.onend = finish;
  utterance.onerror = finish;

  isSpeaking = true;
  isLongSpeechPlaying = item.kind !== 'count';
  speechFinish = finish;
  // 安卓 Chrome 长文本容易被系统回收暂停，定时 resume 保活
  if (speechKeepAlive) clearInterval(speechKeepAlive);
  speechKeepAlive = setInterval(() => {
    try {
      if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
        window.speechSynthesis.pause();
        window.speechSynthesis.resume();
      }
    } catch (_) {}
  }, 6000);

  // watchdog 只作最终兜底；真正结束由 onend 或 speaking 进度监听提前判定
  const estimatedMs = item.kind === 'count'
    ? Math.min(5000, 1200 + text.length * 300)
    : Math.min(30000, 3000 + text.length * 420);
  speechWatchdog = setTimeout(() => {
    try { window.speechSynthesis.cancel(); } catch (_) {}
    if (speechFinish) speechFinish();
  }, estimatedMs);

  try {
    window.speechSynthesis.speak(utterance);
    // 启动进度监听：安卓 onend 不触发时，靠 speaking 状态判定念完，
    // 避免播报标志长时间卡住、报数一直排队（「等很久才报」的根因）
    startSpeechProgressWatch();
  } catch (_) { finish(); }
}

if ('speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    getAllVoices();
    voicesLoaded = true;
    refreshVoiceSelect();
  };
}

/* ===================== 视频声音清理 ===================== */
// 纯视频跟练：进入正式跟练时请求全屏。
// 注意：多种方式都要尝试，旧版在 webkitEnterFullscreen 存在时直接 return，
// 导致安卓上这个方法静默失败时不再走标准的 requestFullscreen，全屏就没生效。
function isVideoFullscreen(videoEl) {
  try {
    if (document.fullscreenElement || document.webkitFullscreenElement) return true;
    if (videoEl && videoEl.webkitDisplayingFullscreen) return true;
  } catch (_) {}
  return false;
}
function enterVideoFullscreen(videoEl) {
  if (!videoEl) return;
  if (isVideoFullscreen(videoEl)) return;
  // 方式一：视频原生全屏（iOS Safari / 部分安卓 WebView，对 video 元素最有效）
  try {
    if (typeof videoEl.webkitEnterFullscreen === 'function') videoEl.webkitEnterFullscreen();
  } catch (_) {}
  // 方式二：标准全屏 API（安卓 Chrome 主用），不因方式一失败而跳过
  try {
    if (!isVideoFullscreen(videoEl) && typeof videoEl.requestFullscreen === 'function') {
      const p = videoEl.requestFullscreen();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  } catch (_) {}
  // 方式三：ms 前缀兼容
  try {
    if (!isVideoFullscreen(videoEl) && typeof videoEl.msRequestFullscreen === 'function') {
      videoEl.msRequestFullscreen();
    }
  } catch (_) {}
}

// v1.66（问题224）：主动退出视频原生全屏。
// iOS 上点视频进的是 webkitEnterFullscreen 原生播放器，它不会因为页面重渲染、
// pause() 或重新设置 playsinline 而自动关闭；组间休息必须显式调 webkitExitFullscreen，
// 否则休息倒计时界面被全屏层挡住，下一组还会在同一个全屏播放器里继续播。
function exitVideoFullscreen(videoEl) {
  if (!videoEl) return;
  iosVideoFullscreenExitAt = Date.now();
  try {
    if (typeof videoEl.webkitExitFullscreen === 'function' &&
        (videoEl.webkitDisplayingFullscreen || isVideoFullscreen(videoEl))) {
      videoEl.webkitExitFullscreen();
      return;
    }
  } catch (_) {}
  try {
    if (document.fullscreenElement === videoEl && typeof document.exitFullscreen === 'function') {
      document.exitFullscreen();
      return;
    }
  } catch (_) {}
  try {
    if (document.webkitFullscreenElement && typeof document.webkitExitFullscreen === 'function') {
      document.webkitExitFullscreen();
    }
  } catch (_) {}
}

// v1.66（问题223）：iOS 原生全屏退出后恢复内联播放。
// 系统退出全屏时会把视频暂停；此时若训练仍在视频/准备阶段且不是用户主动暂停，
// 就主动 play() 一次。有声被拒则立即降级静音重播，绝不出现"卡住不动"。
function resumeInlineVideoAfterFullscreen(videoEl) {
  setTimeout(() => {
    if (!videoEl || !videoEl.isConnected) return;
    if (!runner || runner.paused || runner.phase === 'done' || runner.phase === 'rest') return;
    if (runner.phase !== 'video' && runner.phase !== 'prepare') return;
    if (!videoEl.paused) return;
    const fallbackMuted = () => {
      try { videoEl.muted = true; videoEl.setAttribute('muted', ''); } catch (_) {}
      const p2 = videoEl.play();
      if (p2 && typeof p2.catch === 'function') {
        p2.catch(() => {
          setTimeout(() => {
            if (videoEl.isConnected && videoEl.paused) videoEl.play().catch(() => {});
          }, 250);
        });
      }
    };
    try {
      videoEl.muted = false;
      videoEl.removeAttribute('muted');
      videoEl.volume = voiceSettings.videoVolume ?? 1;
    } catch (_) {}
    const p = videoEl.play();
    if (p && typeof p.catch === 'function') p.catch(fallbackMuted);
  }, 80);
}

// v1.66（问题223）：给训练 video 挂一次 iOS 全屏退出监听。
// video 元素在多组之间复用，用 dataset 标记防止重复绑定。
// iOS 各版本事件支持不一致：webkitendfullscreen 与 webkitpresentationmodechanged 都挂；
// 后者偶发多报，用 wasVideoFullscreen 标记过滤掉"从未进过全屏"的回调。
function watchVideoFullscreenExit(videoEl) {
  if (!videoEl || !isIOSDevice()) return;
  if (videoEl.dataset.fsExitWatched === '1') return;
  videoEl.dataset.fsExitWatched = '1';
  videoEl.addEventListener('webkitbeginfullscreen', () => {
    videoEl.dataset.wasVideoFullscreen = '1';
  });
  const onExit = () => {
    iosVideoFullscreenExitAt = Date.now();
    if (videoEl.dataset.wasVideoFullscreen !== '1') return;
    videoEl.dataset.wasVideoFullscreen = '0';
    resumeInlineVideoAfterFullscreen(videoEl);
  };
  videoEl.addEventListener('webkitendfullscreen', onExit);
  videoEl.addEventListener('webkitpresentationmodechanged', () => {
    if (videoEl.webkitPresentationMode && videoEl.webkitPresentationMode !== 'fullscreen') onExit();
  });
}

// v1.49：纯视频自动播放统一封装（按 Gemini 方案移植）。
// 核心规则：iOS 上非用户手势的自动播放必须保持 muted=true，否则会被 Safari 拦截并暂停；
// 只有在真实点击手势里（点「立即开始」）才传 unmuteOnStart/fullscreenOnStart 去开声+全屏。
// 增强点相对 v1.48：显式 playsInline + webkit-playsinline 属性、loadeddata/canplay 双兜底、播放被拒时降级静音重试。
// 注意：绝不使用 navigator.userActivation 判断手势——定时器回调里它会误报 true（v1.47 根因）。
function bindPureVideoAutoplay(videoEl, { loop = false, unmuteOnStart = false, fullscreenOnStart = false, forceMuted = false, onEnded = null } = {}) {
  if (!videoEl) return;
  // v1.66（问题223）：只挂一次 iOS 全屏退出恢复监听（元素复用时靠 dataset 去重）
  watchVideoFullscreenExit(videoEl);
  const ios = isIOSDevice();
  // 防止 iOS 自动弹原生全屏而中断播放；三处属性都设，兼容老 WebView
  videoEl.playsInline = true;
  videoEl.setAttribute('playsinline', '');
  videoEl.setAttribute('webkit-playsinline', '');
  // v1.52（问题182）：纯视频跟练不需要原生控件，隐藏 iOS 非全屏时点不动的播放三角形
  videoEl.controls = false;
  videoEl.removeAttribute('controls');
  videoEl.loop = Boolean(loop);
  try { videoEl.volume = voiceSettings.videoVolume ?? 1; } catch (_) {}

  // iOS 上非手势自动播放必须静音；用户手势进入时才按选项开声。
  // forceMuted：准备阶段预览专用，安卓也保持静音，避免和要领语音抢声音。
  videoEl.muted = forceMuted || (ios ? !unmuteOnStart : false);
  if (videoEl.muted) videoEl.setAttribute('muted', '');
  else videoEl.removeAttribute('muted');

  videoEl.onended = typeof onEnded === 'function' ? onEnded : null;

  let startedHandled = false;
  const onStarted = () => {
    if (startedHandled) return;
    startedHandled = true;
    try { videoEl.volume = voiceSettings.videoVolume ?? 1; } catch (_) {}
    if (unmuteOnStart) {
      try { videoEl.muted = false; videoEl.removeAttribute('muted'); } catch (_) {}
    }
    if (fullscreenOnStart) enterVideoFullscreen(videoEl);
  };
  videoEl.addEventListener('playing', onStarted, { once: true });

  // v1.50：播放失败必须无条件重试。旧版把重试写在 if (!videoEl.muted) 里，
  // iOS 上此时 muted=true 直接跳过，只剩 loadeddata/canplay 兜底；一旦事件
  // 没触发就永远不播——这是「准备倒计时结束后不自动播」的根因之一。
  let retryCount = 0;
  const retryPlay = () => {
    if (!videoEl.isConnected || !videoEl.paused) return;
    try {
      if (!videoEl.muted) {
        videoEl.muted = true;
        videoEl.setAttribute('muted', '');
      }
      const pMuted = videoEl.play();
      if (pMuted && typeof pMuted.then === 'function') {
        pMuted.then(onStarted).catch(() => {
          if (retryCount++ < 3) setTimeout(retryPlay, 250 * (retryCount + 1));
        });
      }
    } catch (_) {
      if (retryCount++ < 3) setTimeout(retryPlay, 250 * (retryCount + 1));
    }
  };
  const attemptPlay = () => {
    if (!videoEl.isConnected) return;
    try {
      const p = videoEl.play();
      if (p && typeof p.then === 'function') {
        p.then(onStarted).catch(() => {
          // 无条件降级静音重试（含 iOS muted=true 的情况）
          retryCount = 0;
          retryPlay();
          setTimeout(retryPlay, 350);
          setTimeout(retryPlay, 900);
        });
      } else {
        // 旧 WebView 的 play() 可能不返回 Promise，靠事件与延迟兜底
        setTimeout(retryPlay, 350);
      }
    } catch (_) {
      retryCount = 0;
      retryPlay();
      setTimeout(retryPlay, 350);
    }
  };
  attemptPlay();
  // 多事件兜底：任一事件晚于首次调用触发时再补一次播放
  videoEl.addEventListener('loadedmetadata', attemptPlay, { once: true });
  videoEl.addEventListener('loadeddata', attemptPlay, { once: true });
  videoEl.addEventListener('canplay', attemptPlay, { once: true });

  // 用户主动点视频：开声音并全屏（iOS 上这是开声的唯一可靠方式）
  videoEl.onclick = () => {
    try {
      videoEl.muted = false;
      videoEl.removeAttribute('muted');
      videoEl.volume = voiceSettings.videoVolume ?? 1;
      if (videoEl.paused) videoEl.play().catch(() => {});
    } catch (_) {}
    enterVideoFullscreen(videoEl);
  };
}

// v1.50：准备倒计时结束 → 正式跟练，复用准备阶段「正在静音播放」的 video 元素。
// 关键：绝不重建 video、绝不撤销 blob URL。iOS 对动态重建的 video 自动播放极不可靠，
// 复用同一个元素则视频从准备阶段一路播下来，倒计时结束只是取消循环 + 回到开头。
function handoffPrepareVideoToRun(videoEl, { fromGesture = false, onEnded = null } = {}) {
  if (!videoEl) return false;
  // v1.66（问题223）：准备阶段可能未走过 bind，这里补挂一次全屏退出监听
  watchVideoFullscreenExit(videoEl);
  try {
    videoEl.loop = false;
    // 正式跟练从头开始（同一元素内 seek，不会中断 iOS 播放）
    try { videoEl.currentTime = 0; } catch (_) {}
    videoEl.onended = typeof onEnded === 'function' ? onEnded : null;
    videoEl.onclick = () => {
      try {
        videoEl.muted = false;
        videoEl.removeAttribute('muted');
        videoEl.volume = voiceSettings.videoVolume ?? 1;
        if (videoEl.paused) videoEl.play().catch(() => {});
      } catch (_) {}
      enterVideoFullscreen(videoEl);
    };
    if (fromGesture) {
      // 真实点击「立即开始」：同步手势栈里开声 + 全屏
      try {
        videoEl.muted = false;
        videoEl.removeAttribute('muted');
        videoEl.volume = voiceSettings.videoVolume ?? 1;
      } catch (_) {}
      if (videoEl.paused) {
        const p = videoEl.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            // v1.57：iOS 在非真实手势的倒计时回调里开声常被拒。
            // 关键：先静音重试把画面救回来，绝不让视频卡死；全屏失败也不影响播放。
            try { videoEl.muted = true; videoEl.setAttribute('muted', ''); } catch (_) {}
            setTimeout(() => { if (videoEl.isConnected && videoEl.paused) videoEl.play().catch(() => {}); }, 300);
            setTimeout(() => { if (videoEl.isConnected && videoEl.paused) videoEl.play().catch(() => {}); }, 900);
          });
        }
      }
      enterVideoFullscreen(videoEl);
    } else if (isIOSDevice()) {
      // v1.65（问题222）：iOS 自然倒计时结束进入正式视频，改为「有声小窗」播放。
      // 用户点「开始运动」已是真实手势，页面已解锁音频许可；起势准备阶段同一 video
      // 一直在静音播放，倒计时结束后在同一元素上取消静音通常可行。不请求全屏
      // （非手势下全屏会被拒并连带暂停视频，这是早期版本的教训）。
      // 关键兜底：取消静音被拒 → 立刻降级静音重播，绝不让画面卡死。
      try {
        videoEl.muted = false;
        videoEl.removeAttribute('muted');
        videoEl.volume = voiceSettings.videoVolume ?? 1;
      } catch (_) {}
      // 准备阶段视频本就在静音播放，取消静音后 Safari 可能异步暂停；
      // 无论当前 paused 与否都主动 play() 一次验证有声许可，被拒立即降级静音重播。
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          try { videoEl.muted = true; videoEl.setAttribute('muted', ''); } catch (_) {}
          setTimeout(() => { if (videoEl.isConnected && videoEl.paused) videoEl.play().catch(() => {}); }, 300);
          setTimeout(() => { if (videoEl.isConnected && videoEl.paused) videoEl.play().catch(() => {}); }, 900);
        });
      }
    } else {
      // 安卓：沿用原逻辑（用户点过「开始运动」后已具备播放许可，保持有声）
      try {
        videoEl.muted = false;
        videoEl.removeAttribute('muted');
      } catch (_) {}
      if (videoEl.paused) {
        const p = videoEl.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            try { videoEl.muted = true; videoEl.setAttribute('muted', ''); } catch (_) {}
            setTimeout(() => { if (videoEl.isConnected && videoEl.paused) videoEl.play().catch(() => {}); }, 300);
            setTimeout(() => { if (videoEl.isConnected && videoEl.paused) videoEl.play().catch(() => {}); }, 900);
          });
        }
      }
    }
    return true;
  } catch (_) {
    return false;
  }
}

function pauseAllVideos() {
  document.querySelectorAll('video').forEach(video => {
    try { video.pause(); } catch (_) {}
  });
}

function stopAllVideos() {
  document.querySelectorAll('video').forEach(video => {
    try {
      video.onended = null;
      video.onerror = null;
      video.pause();
      video.muted = true;
      video.removeAttribute('src');
      video.load();
    } catch (_) {}
  });
  [runnerVideoObjectUrl, detailVideoObjectUrl].forEach(url => {
    if (url) URL.revokeObjectURL(url);
  });
  runnerVideoObjectUrl = null;
  detailVideoObjectUrl = null;
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLockSentinel) {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      // v1.46：系统会在切后台、锁屏、全屏切换时自动释放唤醒锁，导致屏幕变黑。
      // 释放后若训练仍在进行且页面可见，立即重新申请，避免运动中黑屏。
      if (wakeLockSentinel && typeof wakeLockSentinel.addEventListener === 'function') {
        wakeLockSentinel.addEventListener('release', () => {
          wakeLockSentinel = null;
          if (runner && runner.phase !== 'done' && !runner.paused && !document.hidden) requestWakeLock();
        });
      }
    }
  } catch (_) {}
}

async function releaseWakeLock() {
  try {
    if (wakeLockSentinel) {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch (_) {}
}

function openDialog(id) {
  const dialog = $(id);
  if (dialog && !dialog.open) {
    dialog.showModal();
    // v1.83（需求277）：编辑弹窗打开后按可视视口适配一次（键盘可能已弹出）
    if (dialog.classList.contains('kb-dialog')) setTimeout(fitKbDialogsToViewport, 0);
  }
}
function closeDialog(id) { const dialog = $(id); if (dialog && dialog.open) dialog.close(); }

// v1.83（需求277）：软键盘弹出时把编辑弹窗对齐可视区顶部、压缩高度，让底部保存按钮始终可见；收起时复位
function fitKbDialogsToViewport() {
  if (!window.visualViewport) return;
  const vv = window.visualViewport;
  const keyboardUp = (window.innerHeight - vv.height) > 120;
  document.querySelectorAll('dialog.kb-dialog[open]').forEach(dlg => {
    if (keyboardUp) {
      dlg.style.top = `${Math.max(0, vv.offsetTop || 0) + 6}px`;
      dlg.style.bottom = 'auto';
      dlg.style.marginLeft = 'auto';
      dlg.style.marginRight = 'auto';
      dlg.style.maxHeight = `${Math.max(160, vv.height - 16)}px`;
    } else {
      dlg.style.top = '';
      dlg.style.bottom = '';
      dlg.style.marginLeft = '';
      dlg.style.marginRight = '';
      dlg.style.maxHeight = '';
    }
  });
}

// v1.93（需求289）：外壳高度同步可视视口高度，兼容不支持 dvh 的 Android WebView；
// 顶栏与底栏由 flex 外壳固定，不随视口变化整体平移。
function syncAppShellHeight() {
  const vv = window.visualViewport;
  const h = Math.round(vv ? vv.height : window.innerHeight);
  if (h > 0) document.documentElement.style.setProperty('--app-h', `${h}px`);
}

// 分类管理
async function getCategories() {
  const metaList = await getAll('meta');
  const saved = metaList.find(m => m.key === 'categories')?.value || [];
  const exercises = await getAll('exercises');
  const fromEx = exercises.map(e => e.muscle).filter(Boolean);
  return Array.from(new Set([...DEFAULT_CATEGORIES, ...saved, ...fromEx]));
}

async function addCustomCategory(rawName) {
  const name = String(rawName || '').trim();
  if (!name) return null;
  const cats = await getCategories();
  if (!cats.includes(name)) {
    cats.push(name);
    await put('meta', { key: 'categories', value: cats });
  }
  await populateCategorySelects(name);
  return name;
}

async function populateCategorySelects(selectedMuscle = null) {
  const cats = await getCategories();
  const filterEl = $('muscleFilter');
  const prevFilter = filterEl.value || '全部';
  filterEl.innerHTML = `<option value="全部">全部分类</option>${cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}`;
  filterEl.value = cats.includes(prevFilter) || prevFilter === '全部' ? prevFilter : '全部';

  const exSelect = $('exerciseMuscle');
  const curEx = selectedMuscle || exSelect.value || '臀腿';
  exSelect.innerHTML = cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  exSelect.value = cats.includes(curEx) ? curEx : cats[0];

  const qcSelect = $('qcMuscle');
  if (qcSelect) {
    const curQc = qcSelect.value || '臀腿';
    qcSelect.innerHTML = cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    qcSelect.value = cats.includes(curQc) ? curQc : cats[0];
  }
}

// 首次安装：直接播种 45 个默认动作
async function seedData() {
  const exercises = await getAll('exercises');
  if (exercises.length) return;
  for (const s of DEFAULT_ACTION_PACK) await put('exercises', makePackRecord(s));
}

// 老用户升级：按动作名补齐缺失的默认动作，绝不覆盖用户已有动作（含用户改过的同名动作）
async function migrateActionPack() {
  const META_KEY = 'default-action-pack-v18';
  const metaList = await getAll('meta');
  if (metaList.find(m => m.key === META_KEY)) return;
  const exercises = await getAll('exercises');
  const existingNames = new Set(exercises.map(e => e.name));
  let added = 0;
  for (const s of DEFAULT_ACTION_PACK) {
    if (existingNames.has(s.name)) continue;
    await put('exercises', makePackRecord(s));
    added += 1;
  }
  await put('meta', { key: META_KEY, value: { at: nowIso(), added } });
}

// v1.26 迁移：默认动作改名（去「静音版」、徒手深蹲→深蹲）并补齐新增动作，只动内置、不碰用户自建或改过的动作
async function migrateActionPackV126() {
  const META_KEY = 'default-action-pack-v126';
  const metaList = await getAll('meta');
  if (metaList.find(m => m.key === META_KEY)) return;
  const exercises = await getAll('exercises');
  const renameMap = { '徒手深蹲': '深蹲', '原地高抬腿（静音版）': '原地高抬腿' };
  const existingNames = new Set(exercises.map(e => e.name));
  let renamed = 0, added = 0;
  for (const e of exercises) {
    if (e.builtIn && renameMap[e.name] && !existingNames.has(renameMap[e.name])) {
      await put('exercises', { ...e, name: renameMap[e.name] });
      existingNames.delete(e.name);
      existingNames.add(renameMap[e.name]);
      renamed += 1;
    }
  }
  for (const s of DEFAULT_ACTION_PACK) {
    if (!existingNames.has(s.name)) {
      await put('exercises', makePackRecord(s));
      existingNames.add(s.name);
      added += 1;
    }
  }
  await put('meta', { key: META_KEY, value: { at: nowIso(), renamed, added } });
}

// 通用迁移：补齐后续版本新增的默认动作（如 v1.29 的马步），不覆盖用户已有或改过的动作
async function migrateActionPackLatest() {
  const META_KEY = 'default-action-pack-latest';
  const metaList = await getAll('meta');
  if (metaList.find(m => m.key === META_KEY)) return;
  const exercises = await getAll('exercises');
  const existingNames = new Set(exercises.map(e => e.name));
  let added = [];
  for (const s of DEFAULT_ACTION_PACK) {
    if (!existingNames.has(s.name)) {
      await put('exercises', makePackRecord(s));
      existingNames.add(s.name);
      added.push(s.name);
    }
  }
  await put('meta', { key: META_KEY, value: { at: nowIso(), added } });
}

// v1.36：按课表原名补齐 12 个动作（弹力带推胸等），不覆盖用户已有或改过的同名动作
async function migrateActionPackV136() {
  const META_KEY = 'default-action-pack-v136';
  const metaList = await getAll('meta');
  if (metaList.find(m => m.key === META_KEY)) return;
  const exercises = await getAll('exercises');
  const existingNames = new Set(exercises.map(e => e.name));
  const added = [];
  for (const s of DEFAULT_ACTION_PACK) {
    if (!existingNames.has(s.name)) {
      await put('exercises', makePackRecord(s));
      existingNames.add(s.name);
      added.push(s.name);
    }
  }
  await put('meta', { key: META_KEY, value: { at: nowIso(), added } });
}

// v1.46 迁移：纠正内置动作被误改成「时间型」等类型错误（如弹力带划船应为次数型）。
// 只动 builtIn 且与默认包同名的动作，用户自建动作与改名动作一律不碰。
async function fixBuiltinActionTypesV146() {
  const META_KEY = 'builtin-action-type-fix-v146';
  const metaList = await getAll('meta');
  if (metaList.find(m => m.key === META_KEY)) return;
  const canonical = new Map(DEFAULT_ACTION_PACK.map(s => [s.name, s]));
  const exercises = await getAll('exercises');
  const fixed = [];
  for (const e of exercises) {
    // v1.45 遗留的纯视频默认参数（1组/30次/休息40秒）一并纠正为 1组/1次/休息30秒
    if (e.pureVideo && e.defaultTarget?.sets === 1 && e.defaultTarget?.target === 30 && e.defaultTarget?.restSeconds === 40) {
      await put('exercises', { ...e, defaultTarget: { ...e.defaultTarget, target: 1, restSeconds: 30 } });
      fixed.push(`${e.name}（视频默认参数）`);
      continue;
    }
    if (!e.builtIn) continue;
    const c = canonical.get(e.name);
    if (!c) continue;
    if (e.type !== c.type || Boolean(e.leftRight) !== Boolean(c.leftRight)) {
      await put('exercises', {
        ...e,
        type: c.type,
        leftRight: Boolean(c.leftRight),
        defaultTarget: { ...(e.defaultTarget || {}), target: c.target }
      });
      fixed.push(e.name);
    }
  }
  await put('meta', { key: META_KEY, value: { at: nowIso(), fixed } });
}

// v1.47 迁移：内置动作若缺失节拍（如弹力带划船），按默认动作包补齐；用户自建/改名/纯视频动作不碰
async function fixBuiltinTempoV147() {
  const META_KEY = 'builtin-tempo-fix-v147';
  const metaList = await getAll('meta');
  if (metaList.find(m => m.key === META_KEY)) return;
  const canonical = new Map(DEFAULT_ACTION_PACK.map(s => [s.name, s]));
  const exercises = await getAll('exercises');
  const fixed = [];
  for (const e of exercises) {
    if (!e.builtIn || e.pureVideo) continue;
    const c = canonical.get(e.name);
    if (!c || !Array.isArray(c.tempoPhases) || !c.tempoPhases.length) continue;
    const cur = Array.isArray(e.tempoPhases) ? e.tempoPhases : [];
    // 缺失节拍，或节拍段数明显少于默认（被清空/截断），用默认包补齐
    if (!cur.length || cur.length < c.tempoPhases.length) {
      await put('exercises', { ...e, tempoPhases: c.tempoPhases });
      fixed.push(`${e.name}（${cur.length}段→${c.tempoPhases.length}段）`);
    }
  }
  await put('meta', { key: META_KEY, value: { at: nowIso(), fixed } });
}

// v1.89：把 7 个节奏类动作固化为计时型（time）。这些动作原本内置为计数型，用户已手动改成计时型；
// 若不固化，v1.46 类型修复迁移（fixBuiltinActionTypesV146）会把内置动作按默认包改回计数型。
// 默认包定义已在上方改为 time；本迁移负责把用户手机上已改成 time 的记录锁定，一次性 meta 标记。
const LOCK_TIMED_ACTION_NAMES_V189 = ['登山跑（慢速版）', '原地高抬腿', '开合步', '影子拳击', '开合跳', '波比跳', '肩颈环绕'];
async function lockTimedActionsV189() {
  const META_KEY = 'timed-action-lock-v189';
  const metaList = await getAll('meta');
  if (metaList.find(m => m.key === META_KEY)) return;
  const nameSet = new Set(LOCK_TIMED_ACTION_NAMES_V189);
  const locked = [];
  for (const e of await getAll('exercises')) {
    if (!e.builtIn || !nameSet.has(e.name)) continue;
    if (e.type !== 'time') {
      await put('exercises', { ...e, type: 'time' });
      locked.push(e.name);
    }
  }
  await put('meta', { key: META_KEY, value: { at: nowIso(), locked, names: LOCK_TIMED_ACTION_NAMES_V189 } });
}

// v1.36：三个默认热身课程，首次播种；同名课程已存在则跳过，绝不覆盖用户自建课程
const DEFAULT_WARMUP_PLANS = [
  { name: '跑步热身', items: [
    { name: '开合步', sets: 1, target: 20, restSeconds: 15 },
    { name: '原地高抬腿', sets: 1, target: 20, restSeconds: 15 },
    { name: '猫牛式', sets: 1, target: 12, restSeconds: 15 },
    { name: '90/90 髋部旋转', sets: 1, target: 12, restSeconds: 15 },
    { name: '髋屈肌拉伸', sets: 1, target: 3, restSeconds: 15 }
  ] },
  { name: '臀腿热身', items: [
    { name: '开合步', sets: 1, target: 20, restSeconds: 15 },
    { name: '猫牛式', sets: 1, target: 12, restSeconds: 15 },
    { name: '90/90 髋部旋转', sets: 1, target: 12, restSeconds: 15 },
    { name: '蚌式开合', sets: 1, target: 15, restSeconds: 15 },
    { name: '徒手深蹲', sets: 1, target: 10, restSeconds: 15 },
    { name: '靠墙静蹲', sets: 1, target: 30, restSeconds: 15 }
  ] },
  { name: '胸腹臂热身', items: [
    { name: '开合步', sets: 1, target: 20, restSeconds: 15 },
    { name: '猫牛式', sets: 1, target: 12, restSeconds: 15 },
    { name: '胸大肌门框拉伸', sets: 1, target: 3, restSeconds: 15 },
    { name: '面拉', sets: 1, target: 15, restSeconds: 15 },
    { name: '弹力带划船', sets: 1, target: 15, restSeconds: 15 }
  ] }
];

async function seedDefaultWarmupPlans() {
  const META_KEY = 'default-warmup-plans-v136';
  const metaList = await getAll('meta');
  if (metaList.find(m => m.key === META_KEY)) return;
  const exercises = await getAll('exercises');
  const byName = new Map(exercises.map(e => [e.name, e.id]));
  const plans = await getAll('plans');
  const existingNames = new Set(plans.map(p => p.name));
  const added = [];
  for (const plan of DEFAULT_WARMUP_PLANS) {
    if (existingNames.has(plan.name)) continue;
    const items = plan.items.map(i => ({
      exerciseId: byName.get(i.name),
      sets: i.sets, target: i.target, restSeconds: i.restSeconds
    })).filter(i => i.exerciseId);
    await put('plans', {
      id: makeId(), name: plan.name, items,
      builtIn: true, createdAt: nowIso(), updatedAt: nowIso()
    });
    existingNames.add(plan.name);
    added.push(plan.name);
  }
  await put('meta', { key: META_KEY, value: { at: nowIso(), added } });
}

// v1.52（问题178）：新增 10 个静态拉伸动作 + 3 门约 6–7 分钟的拉伸课程。
// 只播种，不覆盖用户已有同名动作/课程；一次性 meta 标记保证只加一次。
const STRETCH_ACTION_PACK_V152 = [
  { name:'颈部侧拉伸', muscle:'其他', type:'time', leftRight:true, target:20, notes:'坐直或站直，头缓慢向一侧倾，同侧手轻放头侧辅助，肩保持下沉。', cue:'慢点侧倾，别猛拉', tempoPhases:[beat('倾',5,'e'),beat('停',10,'h'),beat('回',5,'i')] },
  { name:'肩颈环绕', muscle:'肩', type:'time', target:8, notes:'双肩向后画圈，幅度由小到大，颈部放松不跟随甩动。', cue:'肩往后绕，别耸肩', tempoPhases:[beat('绕',3,'e'),beat('停',1,'h'),beat('收',2,'i')] },
  { name:'肩胸门框拉伸', muscle:'胸', type:'time', leftRight:true, target:20, notes:'前臂贴门框，肘略高于肩，身体缓慢前转，胸前有拉伸感即可。', cue:'肩下沉，慢慢前转', tempoPhases:[beat('转',5,'e'),beat('停',10,'h'),beat('回',5,'i')] },
  { name:'髋屈肌静态拉伸', muscle:'腿部', type:'time', leftRight:true, target:25, notes:'弓步跪姿，收臀把髋向前推，后侧大腿根部有拉伸感，腰别塌。', cue:'收臀前推，别塌腰', tempoPhases:[beat('推',5,'e'),beat('停',15,'h'),beat('回',5,'i')] },
  { name:'大腿后侧拉伸', muscle:'腿部', type:'time', leftRight:true, target:25, notes:'坐姿一腿伸直，脚尖回勾，从髋部缓慢前倾，背尽量直。', cue:'从髋部前倾，别弓背', tempoPhases:[beat('倾',5,'e'),beat('停',15,'h'),beat('回',5,'i')] },
  { name:'股四头肌拉伸', muscle:'腿部', type:'time', leftRight:true, target:20, notes:'侧卧或站姿抓脚踝，把脚跟轻拉向臀部，膝盖并拢，骨盆别前翻。', cue:'脚跟向臀，骨盆别翻', tempoPhases:[beat('拉',5,'e'),beat('停',10,'h'),beat('放',5,'i')] },
  { name:'小腿拉伸', muscle:'腿部', type:'time', leftRight:true, target:20, notes:'面对墙一腿前一腿后，后腿脚跟踩实地面，缓慢前压。', cue:'脚跟踩实，别弹', tempoPhases:[beat('压',5,'e'),beat('停',10,'h'),beat('放',5,'i')] },
  { name:'坐姿体前屈', muscle:'其他', type:'time', target:30, notes:'坐姿双腿前伸，从髋部缓慢前倾，够不到脚尖也没关系，膝盖微屈。', cue:'背别硬弓，慢慢来', tempoPhases:[beat('倾',6,'e'),beat('停',18,'h'),beat('回',6,'i')] },
  { name:'仰卧脊柱扭转', muscle:'其他', type:'time', leftRight:true, target:20, notes:'仰卧屈膝，双膝并拢缓慢倒向一侧，肩背贴地，头转向反侧。', cue:'慢倒，肩别抬', tempoPhases:[beat('转',5,'e'),beat('停',10,'h'),beat('回',5,'i')] },
  { name:'腹式呼吸放松', muscle:'核心', type:'time', target:30, notes:'仰卧或坐姿，一手放腹一手放胸，鼻吸腹起、口呼腹落，节奏放慢。', cue:'吸到腹部，慢慢呼', tempoPhases:[beat('吸',8,'i'),beat('停',4,'h'),beat('呼',10,'e'),beat('停',8,'h')] }
];

const STRETCH_PLANS_V152 = [
  { name: '全身拉伸放松', items: [
    { name:'猫牛式', sets:1, target:6, restSeconds:8 },
    { name:'肩颈环绕', sets:1, target:8, restSeconds:8 },
    { name:'肩胸门框拉伸', sets:1, target:20, restSeconds:8 },
    { name:'90/90 髋部旋转', sets:1, target:6, restSeconds:8 },
    { name:'大腿后侧拉伸', sets:1, target:25, restSeconds:8 },
    { name:'婴儿式', sets:1, target:20, restSeconds:8 },
    { name:'腹式呼吸放松', sets:1, target:30, restSeconds:0 }
  ] },
  { name: '肩颈胸背拉伸', items: [
    { name:'颈部侧拉伸', sets:1, target:20, restSeconds:8 },
    { name:'肩颈环绕', sets:1, target:8, restSeconds:8 },
    { name:'肩胸门框拉伸', sets:1, target:20, restSeconds:8 },
    { name:'猫牛式', sets:1, target:6, restSeconds:8 },
    { name:'俯卧 Y-T-W', sets:1, target:8, restSeconds:8 },
    { name:'婴儿式', sets:1, target:20, restSeconds:8 },
    { name:'腹式呼吸放松', sets:1, target:30, restSeconds:0 }
  ] },
  { name: '髋腿拉伸', items: [
    { name:'90/90 髋部旋转', sets:1, target:8, restSeconds:8 },
    { name:'髋屈肌静态拉伸', sets:1, target:25, restSeconds:8 },
    { name:'大腿后侧拉伸', sets:1, target:25, restSeconds:8 },
    { name:'股四头肌拉伸', sets:1, target:20, restSeconds:8 },
    { name:'小腿拉伸', sets:1, target:20, restSeconds:8 },
    { name:'坐姿体前屈', sets:1, target:30, restSeconds:0 }
  ] }
];

function makeStretchRecord(s) {
  return {
    id: makeId(),
    name: s.name,
    muscle: s.muscle,
    type: s.type,
    leftRight: Boolean(s.leftRight),
    notes: s.notes,
    cue: s.cue,
    prepSeconds: 5,
    defaultTarget: { sets: 1, target: s.target, weight: 0, restSeconds: 8 },
    tempoPhases: s.tempoPhases,
    videoUrl: '',
    videoBlob: null,
    pureVideo: false,
    createdAt: nowIso(),
    builtIn: true
  };
}

async function seedStretchPlansV152() {
  const META_KEY = 'stretch-plans-v152';
  const metaList = await getAll('meta');
  if (metaList.find(m => m.key === META_KEY)) return;

  const exercises = await getAll('exercises');
  const byName = new Map(exercises.map(e => [e.name, e.id]));
  for (const s of STRETCH_ACTION_PACK_V152) {
    if (byName.has(s.name)) continue;
    const rec = makeStretchRecord(s);
    await put('exercises', rec);
    byName.set(s.name, rec.id);
  }

  const plans = await getAll('plans');
  const planNames = new Set(plans.map(p => p.name));
  const added = [];
  for (const plan of STRETCH_PLANS_V152) {
    if (planNames.has(plan.name)) continue;
    const items = plan.items.map(i => ({
      exerciseId: byName.get(i.name),
      sets: i.sets, target: i.target, restSeconds: i.restSeconds
    })).filter(i => i.exerciseId);
    await put('plans', {
      id: makeId(), name: plan.name, items,
      builtIn: true, createdAt: nowIso(), updatedAt: nowIso()
    });
    planNames.add(plan.name);
    added.push(plan.name);
  }
  await put('meta', { key: META_KEY, value: { at: nowIso(), added } });
}

// v1.74：腰背舒缓（睡前/下班后放松）8 个专属动作 + 1 门默认课程。
// 动作统一带「·腰背」后缀，与动作库已有同名动作完全独立，专属节拍/要领不互相污染；
// 只播种，不覆盖用户已有同名动作/课程；一次性 meta 标记保证只加一次。
const BACK_ACTION_PACK_V174 = [
  { name:'婴儿式·腰背', muscle:'其他', type:'time', sets:1, restSeconds:8, target:60, notes:'臀部坐向脚跟，双手向前伸直，额头贴地，深呼吸放松整个后背。', cue:'随呼吸，放松背', tempoPhases:[beat('稳',5,'h'),beat('吸',3,'i'),beat('呼',4,'e')] },
  { name:'猫牛式·腰背', muscle:'其他', type:'reps', sets:1, restSeconds:8, target:10, notes:'吸气塌腰抬头，呼气拱背低头；用骨盆带动脊柱逐节活动，动作放慢，幅度温和。', cue:'随呼吸，慢慢来', tempoPhases:[beat('吸',3,'i'),beat('呼',3,'e')] },
  { name:'仰卧抱膝·腰背', muscle:'腰腹', type:'time', sets:1, restSeconds:8, target:36, notes:'双膝并拢抱向胸口，下背尽量贴地（舒适即可，别硬压），可左右轻轻摇晃。', cue:'下背尽量贴地，别硬压', tempoPhases:[beat('稳',5,'h'),beat('吸',3,'i'),beat('呼',4,'e')] },
  { name:'死虫式·腰背', muscle:'核心', type:'reps', leftRight:true, sets:2, restSeconds:8, target:8, notes:'腰部自然贴地、手背能感到轻微压力即可，全程正常呼吸；呼气对侧手脚伸直、吸气收回，核心收紧。初学可先只伸手或只伸腿。', cue:'腰自然贴地，正常呼吸', tempoPhases:[beat('伸',3,'i'),beat('收',2,'e')] },
  { name:'爬床后踢腿·腰背', muscle:'臀部', type:'reps', leftRight:true, sets:2, restSeconds:8, target:10, notes:'腹部贴床、髋在床沿、小腿垂到床外脚踩地；先夹紧臀部再抬腿，抬到腿与身体接近平齐即可（别更高），顶峰停 1 秒后慢慢放下，腹部始终贴床、骨盆不翻。', cue:'腹贴床，夹臀别用腰', tempoPhases:[beat('抬',2,'e'),beat('停',1,'h'),beat('放',2,'i')] },
  { name:'髋屈肌拉伸·腰背', muscle:'腿部', type:'time', leftRight:true, sets:1, restSeconds:8, target:30, notes:'跪姿弓箭步，一膝跪地、另一脚在前踩实，骨盆向后倾（尾巴骨往下收），感觉前腿大腿根部被拉开即可，别塌腰。', cue:'收髋别塌腰', tempoPhases:[beat('吸',3,'i'),beat('呼',3,'e')] },
  { name:'快乐婴儿式·腰背', muscle:'其他', type:'time', sets:1, restSeconds:8, target:48, notes:'双腿打开抓脚掌，腰骶尽量贴地（贴不到可在膝下垫枕，别硬压），感受大腿内侧拉伸，可左右轻晃。', cue:'腰骶尽量贴地，别硬压', tempoPhases:[beat('稳',5,'h'),beat('吸',3,'i'),beat('呼',4,'e')] },
  { name:'腹式呼吸·腰背', muscle:'核心', type:'time', sets:1, restSeconds:0, target:60, notes:'吸气 4 秒肚子鼓起，呼气 6 秒肚子瘪下，盆底和腰部彻底放松，共 6 个循环。', cue:'吸4呼6，慢慢来', tempoPhases:[beat('吸',4,'i'),beat('呼',6,'e')] }
];

const BACK_PLAN_V174 = { name: '腰背舒缓', items: [
  { name:'婴儿式·腰背', sets:1, target:60, restSeconds:8 },
  { name:'猫牛式·腰背', sets:1, target:10, restSeconds:8 },
  { name:'仰卧抱膝·腰背', sets:1, target:36, restSeconds:8 },
  { name:'死虫式·腰背', sets:2, target:8, restSeconds:8 },
  { name:'爬床后踢腿·腰背', sets:2, target:10, restSeconds:8 },
  { name:'髋屈肌拉伸·腰背', sets:1, target:30, restSeconds:8 },
  { name:'快乐婴儿式·腰背', sets:1, target:48, restSeconds:8 },
  { name:'腹式呼吸·腰背', sets:1, target:60, restSeconds:0 }
] };

function makeBackRecordV174(s) {
  return {
    id: makeId(),
    name: s.name,
    muscle: s.muscle,
    type: s.type,
    leftRight: Boolean(s.leftRight),
    notes: s.notes,
    cue: s.cue,
    prepSeconds: 5,
    defaultTarget: { sets: s.sets ?? 1, target: s.target, weight: 0, restSeconds: s.restSeconds ?? 8 },
    tempoPhases: s.tempoPhases,
    videoUrl: '',
    videoBlob: null,
    pureVideo: false,
    createdAt: nowIso(),
    builtIn: true
  };
}

async function seedBackReliefPlanV174() {
  const META_KEY = 'back-relief-plan-v174';
  const metaList = await getAll('meta');
  if (metaList.find(m => m.key === META_KEY)) return;
  const exercises = await getAll('exercises');
  const byName = new Map(exercises.map(e => [e.name, e.id]));
  for (const s of BACK_ACTION_PACK_V174) {
    if (byName.has(s.name)) continue;
    const rec = makeBackRecordV174(s);
    await put('exercises', rec);
    byName.set(s.name, rec.id);
  }
  const plans = await getAll('plans');
  const planNames = new Set(plans.map(p => p.name));
  const added = [];
  if (!planNames.has(BACK_PLAN_V174.name)) {
    const items = BACK_PLAN_V174.items.map(i => ({
      exerciseId: byName.get(i.name),
      sets: i.sets, target: i.target, restSeconds: i.restSeconds
    })).filter(i => i.exerciseId);
    await put('plans', {
      id: makeId(), name: BACK_PLAN_V174.name, items,
      builtIn: true, createdAt: nowIso(), updatedAt: nowIso()
    });
    added.push(BACK_PLAN_V174.name);
  }
  await put('meta', { key: META_KEY, value: { at: nowIso(), added } });
}

// v1.76（问题256）：整合 v1.74 的 8 个「·腰背」后缀动作。
// 有同名原动作的：课程与历史记录改指原动作 ID，删除后缀动作（节拍回退为原动作设置，用户已确认可接受）。
// 无同名原动作的（仰卧抱膝/爬床后踢腿/快乐婴儿式/腹式呼吸）：不能删，改为去掉后缀的同名动作、保留其专属参数与历史。
// 用 meta 标记只跑一次；恢复备份后 meta 被清空会自动重跑，幂等。
const BACK_MERGE_META_KEY = 'back-action-merge-v176';
const BACK_SUFFIX_V174 = '·腰背';
async function migrateBackActionNamesV176() {
  const metas = await getAll('meta');
  if (metas.find(m => m.key === BACK_MERGE_META_KEY)) return;
  const exercises = await getAll('exercises');
  const byName = new Map(exercises.map(e => [e.name, e]));
  const idMap = new Map();     // 后缀动作 id -> 最终 id
  const renameIds = new Set(); // 需要去后缀（保留 id）的动作
  const removeIds = new Set(); // 需要删除的后缀动作
  for (const ex of exercises) {
    if (typeof ex.name !== 'string' || !ex.name.endsWith(BACK_SUFFIX_V174)) continue;
    const baseName = ex.name.slice(0, -BACK_SUFFIX_V174.length);
    const original = byName.get(baseName);
    if (original && original.id !== ex.id) {
      idMap.set(ex.id, original.id);
      removeIds.add(ex.id);
    } else if (!original) {
      idMap.set(ex.id, ex.id);
      renameIds.add(ex.id);
    }
  }
  if (!idMap.size) {
    await put('meta', { key: BACK_MERGE_META_KEY, value: { at: nowIso(), merged: 0, renamed: 0 } });
    return;
  }
  // 课程引用：指向最终 ID（腰背舒缓课程保留原参数，只换 exerciseId）
  for (const plan of await getAll('plans')) {
    let changed = false;
    const items = (plan.items || []).map(it => {
      const finalId = idMap.get(it.exerciseId);
      if (finalId && finalId !== it.exerciseId) { changed = true; return { ...it, exerciseId: finalId }; }
      return it;
    });
    if (changed) await put('plans', { ...plan, items });
  }
  // 训练历史：exerciseId 指向最终 ID，展示名去掉后缀
  for (const sess of await getAll('sessions')) {
    let changed = false;
    const exs = (sess.exercises || []).map(e => {
      const finalId = idMap.get(e.exerciseId);
      let next = e;
      if (finalId && finalId !== e.exerciseId) { changed = true; next = { ...next, exerciseId: finalId }; }
      if (typeof next.name === 'string' && next.name.endsWith(BACK_SUFFIX_V174)) {
        changed = true;
        next = { ...next, name: next.name.slice(0, -BACK_SUFFIX_V174.length) };
      }
      return next;
    });
    if (changed) await put('sessions', { ...sess, exercises: exs });
  }
  // 快捷格子：动作快捷指向最终 ID
  const shortcuts = await getShortcuts();
  let scChanged = false;
  shortcuts.exercises = shortcuts.exercises.map(id => {
    const finalId = idMap.get(id);
    if (finalId && finalId !== id) { scChanged = true; return finalId; }
    return id;
  });
  if (scChanged) await saveShortcuts(shortcuts);
  // 无同名原动作的：去后缀保留；有同名原动作的：删除后缀动作
  for (const id of renameIds) {
    const ex = exercises.find(e => e.id === id);
    if (ex) await put('exercises', { ...ex, name: ex.name.slice(0, -BACK_SUFFIX_V174.length) });
  }
  for (const id of removeIds) await remove('exercises', id);
  await put('meta', { key: BACK_MERGE_META_KEY, value: { at: nowIso(), merged: removeIds.size, renamed: renameIds.size } });
}

// v1.81（需求273）：久坐舒缓两门课程——「腰背舒缓」（在原课程上改造）与「胸肩颈背舒缓」（新建）。
// 节拍绑在动作上，故新建带「·舒缓」后缀的专属动作承载本套节拍，不修改任何已有动作、
// 也不影响引用同名动作的其它课程；一次性 meta 标记保证只播种一次，之后用户可自由改。
const CALM_META_KEY_V181 = 'soothing-plans-v181';
const CALM_SUFFIX_V181 = '·舒缓';

const CALM_ACTION_PACK_V181 = [
  // 腰背舒缓
  { name:'婴儿式', muscle:'其他', type:'time', sets:1, restSeconds:8, target:45,
    notes:'臀部坐向脚跟，双手向前伸直，额头贴地，随呼吸放松整个后背。', cue:'随呼吸，放松背',
    tempoPhases:[beat('稳',5,'h'),beat('吸',4,'i'),beat('呼',6,'e')] },
  { name:'猫牛式', muscle:'其他', type:'reps', sets:1, restSeconds:8, target:10,
    notes:'吸气塌腰抬头，呼气拱背低头；用骨盆带动脊柱逐节活动，放慢、幅度温和。', cue:'随呼吸，慢慢来',
    tempoPhases:[beat('吸',4,'i'),beat('呼',4,'e')] },
  { name:'仰卧抱膝', muscle:'腰腹', type:'time', sets:1, restSeconds:8, target:40,
    notes:'双膝并拢抱向胸口，下背舒适贴地即可、别硬压，可左右轻轻摇晃。', cue:'下背贴地，别硬压',
    tempoPhases:[beat('稳',5,'h'),beat('吸',4,'i'),beat('呼',6,'e')] },
  { name:'髋屈肌拉伸', muscle:'腿部', type:'time', leftRight:true, sets:1, restSeconds:6, target:30,
    notes:'跪姿弓箭步，一膝跪地、另一脚在前踩实，骨盆后倾（尾骨下收）拉开大腿根部，别塌腰。', cue:'收髋别塌腰',
    tempoPhases:[beat('推',4,'e'),beat('停',20,'h'),beat('回',6,'i')] },
  { name:'快乐婴儿式', muscle:'其他', type:'time', sets:1, restSeconds:8, target:48,
    notes:'双腿打开抓脚掌，腰骶舒适贴地（贴不到可膝下垫枕），感受大腿内侧拉伸，可左右轻晃。', cue:'腰骶贴地，别硬压',
    tempoPhases:[beat('稳',5,'h'),beat('吸',4,'i'),beat('呼',6,'e')] },
  { name:'腹式呼吸', muscle:'核心', type:'time', sets:1, restSeconds:0, target:40,
    notes:'吸气 4 秒肚子鼓起，呼气 6 秒肚子瘪下，盆底和腰部彻底放松，慢慢来。', cue:'吸4呼6，慢慢来',
    tempoPhases:[beat('吸',4,'i'),beat('呼',6,'e')] },
  // 胸肩颈背舒缓
  { name:'肩颈环绕', muscle:'肩', type:'time', sets:1, restSeconds:6, target:8,
    notes:'双肩向后画圈，幅度由小到大，颈部放松不跟随甩动。', cue:'肩往后绕，别耸肩',
    tempoPhases:[beat('绕',3,'e'),beat('停',2,'h'),beat('收',3,'i')] },
  { name:'颈部侧拉伸', muscle:'其他', type:'time', leftRight:true, sets:1, restSeconds:6, target:20,
    notes:'坐直或站直，头缓慢向一侧倾，同侧手轻放头侧辅助，肩保持下沉。', cue:'慢点侧倾，别猛拉',
    tempoPhases:[beat('倾',4,'e'),beat('停',12,'h'),beat('回',4,'i')] },
  { name:'肩胸门框拉伸', muscle:'胸', type:'time', leftRight:true, sets:1, restSeconds:6, target:20,
    notes:'前臂贴门框，肘略高于肩，身体缓慢前转，胸前有拉伸感即可。', cue:'肩下沉，慢慢前转',
    tempoPhases:[beat('转',4,'e'),beat('停',12,'h'),beat('回',4,'i')] },
  { name:'俯卧 Y-T-W', muscle:'背', type:'reps', sets:1, restSeconds:8, target:8,
    notes:'俯身，双臂依次摆成 Y、T、W 形，收紧上背。', cue:'肩胛夹紧，别耸肩',
    tempoPhases:[beat('展',2,'e'),beat('停',2,'h'),beat('收',3,'i')] },
  { name:'仰卧脊柱扭转', muscle:'其他', type:'time', leftRight:true, sets:1, restSeconds:6, target:20,
    notes:'仰卧屈膝，双膝并拢缓慢倒向一侧，肩背贴地，头转向反侧。', cue:'慢倒，肩别抬',
    tempoPhases:[beat('转',4,'e'),beat('停',12,'h'),beat('回',4,'i')] }
];

const CALM_PLANS_V181 = [
  { name:'腰背舒缓', items:[
    { name:'婴儿式', sets:1, target:45, restSeconds:8 },
    { name:'猫牛式', sets:1, target:10, restSeconds:8 },
    { name:'仰卧抱膝', sets:1, target:40, restSeconds:8 },
    { name:'髋屈肌拉伸', sets:1, target:30, restSeconds:6 },
    { name:'快乐婴儿式', sets:1, target:48, restSeconds:8 },
    { name:'腹式呼吸', sets:1, target:40, restSeconds:0 }
  ] },
  { name:'胸肩颈背舒缓', items:[
    { name:'肩颈环绕', sets:1, target:8, restSeconds:6 },
    { name:'颈部侧拉伸', sets:1, target:20, restSeconds:6 },
    { name:'肩胸门框拉伸', sets:1, target:20, restSeconds:6 },
    { name:'俯卧 Y-T-W', sets:1, target:8, restSeconds:8 },
    { name:'仰卧脊柱扭转', sets:1, target:20, restSeconds:6 }
  ] }
];

function makeCalmRecordV181(s) {
  return {
    id: makeId(),
    name: `${s.name}${CALM_SUFFIX_V181}`,
    muscle: s.muscle,
    type: s.type,
    leftRight: Boolean(s.leftRight),
    notes: s.notes,
    cue: s.cue,
    prepSeconds: 5,
    defaultTarget: { sets: s.sets ?? 1, target: s.target, weight: 0, restSeconds: s.restSeconds ?? 8 },
    tempoPhases: s.tempoPhases,
    videoUrl: '',
    videoBlob: null,
    pureVideo: false,
    createdAt: nowIso(),
    builtIn: true
  };
}

async function seedSoothingPlansV181() {
  const metas = await getAll('meta');
  if (metas.find(m => m.key === CALM_META_KEY_V181)) return;
  const exercises = await getAll('exercises');
  const byName = new Map(exercises.map(e => [e.name, e.id]));
  for (const s of CALM_ACTION_PACK_V181) {
    const fullName = `${s.name}${CALM_SUFFIX_V181}`;
    if (byName.has(fullName)) continue;
    const rec = makeCalmRecordV181(s);
    await put('exercises', rec);
    byName.set(fullName, rec.id);
  }
  const plans = await getAll('plans');
  const planByName = new Map(plans.map(p => [p.name, p]));
  const added = [];
  for (const def of CALM_PLANS_V181) {
    const items = def.items.map(i => {
      const id = byName.get(`${i.name}${CALM_SUFFIX_V181}`);
      return id ? { exerciseId: id, sets: i.sets, target: i.target, restSeconds: i.restSeconds } : null;
    }).filter(Boolean);
    const existing = planByName.get(def.name);
    if (existing) {
      // 腰背舒缓：在原课程上改造 items，保留课程 id/创建时间，课表关联与历史不断链
      await put('plans', { ...existing, items, builtIn: true, updatedAt: nowIso() });
    } else {
      await put('plans', {
        id: makeId(), name: def.name, items,
        builtIn: true, createdAt: nowIso(), updatedAt: nowIso()
      });
    }
    added.push(def.name);
  }
  await put('meta', { key: CALM_META_KEY_V181, value: { at: nowIso(), added } });
}

// v1.89：v1.81 舒缓动作去掉「·舒缓」后缀。去后缀后若动作库已有同名动作（默认动作），
// 则课程/训练历史/快捷格子全部改指向默认动作 id，并删除这个带后缀的重复动作；
// 若无同名则原地去后缀保留 id。参照 v1.76「·腰背」去重迁移范式，一次性 meta 标记。
const CALM_DEDUP_META_KEY_V189 = 'calm-action-dedup-v189';
async function dedupCalmActionNamesV189() {
  const metas = await getAll('meta');
  if (metas.find(m => m.key === CALM_DEDUP_META_KEY_V189)) return;
  const exercises = await getAll('exercises');
  const byName = new Map(exercises.map(e => [e.name, e]));
  const idMap = new Map();     // 后缀动作 id -> 最终 id
  const renameIds = new Set(); // 无同名：去后缀保留 id
  const removeIds = new Set(); // 有同名：删除后缀动作
  for (const ex of exercises) {
    if (typeof ex.name !== 'string' || !ex.name.endsWith(CALM_SUFFIX_V181)) continue;
    const baseName = ex.name.slice(0, -CALM_SUFFIX_V181.length);
    const original = byName.get(baseName);
    if (original && original.id !== ex.id) {
      idMap.set(ex.id, original.id);
      removeIds.add(ex.id);
    } else if (!original) {
      idMap.set(ex.id, ex.id);
      renameIds.add(ex.id);
    }
  }
  if (!idMap.size) {
    await put('meta', { key: CALM_DEDUP_META_KEY_V189, value: { at: nowIso(), merged: 0, renamed: 0 } });
    return;
  }
  // 课程引用：指向最终 ID（保留原组数/目标/休息）
  for (const plan of await getAll('plans')) {
    let changed = false;
    const items = (plan.items || []).map(it => {
      const finalId = idMap.get(it.exerciseId);
      if (finalId && finalId !== it.exerciseId) { changed = true; return { ...it, exerciseId: finalId }; }
      return it;
    });
    if (changed) await put('plans', { ...plan, items });
  }
  // 训练历史：exerciseId 指向最终 ID，展示名去掉后缀
  for (const sess of await getAll('sessions')) {
    let changed = false;
    const exs = (sess.exercises || []).map(e => {
      const finalId = idMap.get(e.exerciseId);
      let next = e;
      if (finalId && finalId !== e.exerciseId) { changed = true; next = { ...next, exerciseId: finalId }; }
      if (typeof next.name === 'string' && next.name.endsWith(CALM_SUFFIX_V181)) {
        changed = true;
        next = { ...next, name: next.name.slice(0, -CALM_SUFFIX_V181.length) };
      }
      return next;
    });
    if (changed) await put('sessions', { ...sess, exercises: exs });
  }
  // 快捷格子：动作快捷指向最终 ID
  const shortcuts = await getShortcuts();
  let scChanged = false;
  shortcuts.exercises = shortcuts.exercises.map(id => {
    const finalId = idMap.get(id);
    if (finalId && finalId !== id) { scChanged = true; return finalId; }
    return id;
  });
  if (scChanged) await saveShortcuts(shortcuts);
  // 无同名：去后缀保留；有同名：删除后缀动作
  for (const id of renameIds) {
    const ex = exercises.find(e => e.id === id);
    if (ex) await put('exercises', { ...ex, name: ex.name.slice(0, -CALM_SUFFIX_V181.length) });
  }
  for (const id of removeIds) await remove('exercises', id);
  await put('meta', { key: CALM_DEDUP_META_KEY_V189, value: { at: nowIso(), merged: removeIds.size, renamed: renameIds.size } });
}

// v1.88（用户新增）：默认课程「核心塑形·腹肌训练」。8 个动作全部引用现有动作库（节拍绑在动作上，
// 无需新增动作），覆盖上腹/下腹/侧腹/深层核心并含激活与放松；护腰思路，不放仰卧起坐、直腿举腿。
// 一次性 meta 标记保证只播种一次；同名课程已存在则补齐 items，不覆盖用户自己的改动。
const CORE_META_KEY_V188 = 'core-shaping-plan-v188';
const CORE_PLAN_NAME_V188 = '核心塑形·腹肌训练';
const CORE_PLAN_ITEMS_V188 = [
  { name:'腹式呼吸',     sets:1, target:60,        restSeconds:0 },
  { name:'死虫式',       sets:3, target:12,        restSeconds:40 },
  { name:'卷腹',         sets:3, target:15,        restSeconds:40 },
  { name:'反向卷腹',     sets:3, target:12,        restSeconds:40 },
  { name:'侧平板支撑',   sets:3, target:30,        restSeconds:40 },
  { name:'鸟狗式',       sets:3, target:12,        restSeconds:40 },
  { name:'平板支撑',     sets:3, target:40,        restSeconds:40 },
  { name:'腹式呼吸放松', sets:1, target:60,        restSeconds:0 }
];

async function seedCoreShapingPlanV188() {
  const metas = await getAll('meta');
  if (metas.find(m => m.key === CORE_META_KEY_V188)) return;
  const exercises = await getAll('exercises');
  const byName = new Map(exercises.map(e => [e.name, e.id]));
  const plans = await getAll('plans');
  const items = CORE_PLAN_ITEMS_V188.map(i => {
    const id = byName.get(i.name);
    return id ? { exerciseId: id, sets: i.sets, target: i.target, restSeconds: i.restSeconds } : null;
  }).filter(Boolean);
  const existing = plans.find(p => p.name === CORE_PLAN_NAME_V188);
  if (existing) {
    // 同名课程已存在：不覆盖用户已改内容，只在缺 items 时补齐
    if (!existing.items || !existing.items.length) {
      await put('plans', { ...existing, items, builtIn: true, updatedAt: nowIso() });
    }
  } else {
    await put('plans', {
      id: makeId(), name: CORE_PLAN_NAME_V188, items,
      builtIn: true, createdAt: nowIso(), updatedAt: nowIso()
    });
  }
  await put('meta', { key: CORE_META_KEY_V188, value: { at: nowIso(), added: items.length, name: CORE_PLAN_NAME_V188 } });
}

// v1.75（问题257/258）：课程页与动作页各 8 个自定义快捷格子，配置存 meta 并纳入备份
const SHORTCUT_META_KEY = 'shortcuts-v175';
const SHORTCUT_SLOTS = 8;
let shortcutEditing = null;

async function getShortcuts() {
  const found = (await getAll('meta')).find(m => m.key === SHORTCUT_META_KEY);
  const raw = found?.value || {};
  return {
    plans: Array.from({ length: SHORTCUT_SLOTS }, (_, i) => (Array.isArray(raw.plans) ? (raw.plans[i] || '') : '')),
    exercises: Array.from({ length: SHORTCUT_SLOTS }, (_, i) => (Array.isArray(raw.exercises) ? (raw.exercises[i] || '') : ''))
  };
}
async function saveShortcuts(value) {
  await put('meta', { key: SHORTCUT_META_KEY, value });
}
async function renderShortcutGrid(kind) {
  const wrap = $(kind === 'plans' ? 'planShortcutGrid' : 'exerciseShortcutGrid');
  if (!wrap) return;
  const [shortcuts, items] = await Promise.all([
    getShortcuts(), getAll(kind === 'plans' ? 'plans' : 'exercises')
  ]);
  const byId = new Map(items.map(x => [x.id, x]));
  wrap.innerHTML = shortcuts[kind].map((id, i) => {
    const target = id ? byId.get(id) : null;
    const label = target ? (target.name || '未命名') : '＋';
    // v1.82（需求274/275）：空格子整格点击弹选择框去绑定
    if (!target) {
      return `<div class="shortcut-cell empty">`
        + `<button type="button" class="shortcut-main" data-shortcut-edit="${kind}:${i}" title="点击选择${kind === 'plans' ? '课程' : '动作'}">${escapeHtml(label)}</button></div>`;
    }
    // v1.82（需求274/275）：已绑定格子——主体点击进入查看课程/编辑动作；右上角 ✎ 换绑或清空此格
    return `<div class="shortcut-cell">`
      + `<button type="button" class="shortcut-main" data-shortcut-open="${kind}:${i}" title="点击${kind === 'plans' ? '查看课程' : '编辑动作'}">${escapeHtml(label)}</button>`
      + `<button type="button" class="shortcut-corner" data-shortcut-edit="${kind}:${i}" title="换绑或清空此格">✎</button></div>`;
  }).join('');
  // v2.01（需求307）：按父容器真实宽度缩放长名称字号，避免课程名把固定格子挤出屏幕
  fitShortcutLabels(wrap);
}
// v2.01（需求307）：8 个小格子尺寸固定四等分，名称过长时逐档缩小字号（最小 8px，仍放不下才省略号）
function fitShortcutLabels(wrap) {
  if (!wrap) return;
  wrap.querySelectorAll('.shortcut-main').forEach(btn => {
    btn.style.fontSize = '';
    const text = (btn.textContent || '').trim();
    if (!text || text === '＋' || btn.classList.contains('empty')) return;
    let size = 12;
    btn.style.fontSize = size + 'px';
    while (size > 8 && btn.scrollWidth > btn.clientWidth) {
      size = Math.max(8, size - 0.5);
      btn.style.fontSize = size + 'px';
    }
  });
}
async function renderShortcutGrids() {
  await renderShortcutGrid('plans');
  await renderShortcutGrid('exercises');
}
async function openShortcutDialog(kind, index) {
  shortcutEditing = { kind, index };
  const items = await getAll(kind === 'plans' ? 'plans' : 'exercises');
  $('shortcutDialogTitle').textContent = kind === 'plans' ? '选择课程快捷方式' : '选择动作快捷方式';
  $('shortcutOptions').innerHTML = items.map(x =>
    `<button type="button" class="shortcut-option" data-shortcut-pick="${escapeHtml(x.id)}">${escapeHtml(x.name || '未命名')}</button>`
  ).join('') || '<p class="muted">还没有可选择的课程或动作，请先新建。</p>';
  openDialog('shortcutDialog');
}
async function pickShortcut(id) {
  if (!shortcutEditing) return;
  const shortcuts = await getShortcuts();
  shortcuts[shortcutEditing.kind][shortcutEditing.index] = id;
  await saveShortcuts(shortcuts);
  closeDialog('shortcutDialog');
  await renderShortcutGrids();
  showToast('快捷方式已设置');
}
async function clearShortcut() {
  if (!shortcutEditing) return;
  const shortcuts = await getShortcuts();
  shortcuts[shortcutEditing.kind][shortcutEditing.index] = '';
  await saveShortcuts(shortcuts);
  closeDialog('shortcutDialog');
  await renderShortcutGrids();
  showToast('已清空该格子');
}
// v1.34：把内置动作里「保持/停顿」节拍的老蓝色改成新黄色，不动用户自建动作
async function migrateBeatHoldColorV134() {
  const META_KEY = 'beat-hold-color-v134';
  const metaList = await getAll('meta');
  if (metaList.find(m => m.key === META_KEY)) return;
  const exercises = await getAll('exercises');
  let updated = 0;
  for (const e of exercises) {
    if (!e.builtIn || !Array.isArray(e.tempoPhases)) continue;
    let changed = false;
    const phases = e.tempoPhases.map(p => {
      if (p && p.color === '#3b82f6') { changed = true; return { ...p, color: '#f59e0b' }; }
      return p;
    });
    if (changed) {
      await put('exercises', { ...e, tempoPhases: phases });
      updated += 1;
    }
  }
  await put('meta', { key: META_KEY, value: { at: nowIso(), updated } });
}

function navigate(page, options = {}) {
  const { persist = true, scroll = true } = options;
  if (!document.getElementById(`page-${page}`)) page = 'home';

  // v1.44：离开课表页时自动退出横屏布局，避免样式影响其他页面
  if (page !== 'weekly' && typeof document !== 'undefined' &&
      document.documentElement.classList.contains('weekly-landscape-mode')) {
    try { exitWeeklyLandscape(); } catch (_) {}
  }

  currentPage = page;
  document.querySelectorAll('.page').forEach(el => el.classList.toggle('active', el.id === `page-${page}`));
  document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.page === page));
  if (page === 'home') renderHome();
  if (page === 'exercises') {
    // 切走再切回时清空搜索与分类筛选，避免上次条件把动作藏起来
    $('exerciseSearch').value = '';
    $('muscleFilter').value = '全部';
    syncSearchClearState('exerciseSearch');
    renderExercises();
  }
  if (page === 'plans') {
    // v1.67（问题230）：与动作搜索一致，切走再切回清空课程搜索，避免上次条件把课程藏起来
    if ($('planSearch')) $('planSearch').value = '';
    syncSearchClearState('planSearch');
    renderPlans();
  }
  if (page === 'weekly') {
    // v1.67（问题227）：每次进入课表页回到真实当前周，避免停在上次看的历史周
    weeklyViewWeekStart = null;
    weeklyCopiedFromWeek = null;
    renderWeeklyTable();
  }
  if (page === 'history') renderHistory();
  if (page === 'data') {
    updateStorageStatus();
  }
  if (persist) localStorage.setItem(PAGE_STORAGE_KEY, page);
  if (options.focus) {
    setTimeout(() => {
      const el = $(options.focus);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  } else if (scroll) {
    // v1.93（需求289）：文档本身不再滚动，切页回顶滚动 #appMain 内部容器。
    const main = $('appMain');
    if (main) main.scrollTop = 0;
    window.scrollTo(0, 0);
  }
}

function restoreSavedPage() {
  const saved = localStorage.getItem(PAGE_STORAGE_KEY);
  if (saved && document.getElementById(`page-${saved}`)) {
    navigate(saved, { persist: false, scroll: false });
  }
}

/* ===================== 下拉刷新：只刷新当前页，不回首页 ===================== */
function initPullRefresh() {
  const indicator = $('pullIndicator');
  let startY = 0;
  let pulling = false;
  let pullAmount = 0;

  const atTop = () => {
    // v1.93：滚动容器改为 #appMain，下拉刷新只认内容区是否到顶
    const main = $('appMain');
    const scrollTop = main ? main.scrollTop : (window.scrollY || (document.scrollingElement || document.documentElement).scrollTop || 0);
    return scrollTop <= 0;
  };
  const reset = () => {
    if (!indicator) return;
    indicator.classList.remove('show');
    indicator.style.height = '';
    indicator.textContent = '下拉刷新当前页面...';
  };

  // 对话框内部有自己的滚动容器，绝对不能在这里触发下拉刷新，
  // 否则 touchmove 的 preventDefault 会拦截弹窗内滚动，导致“添加课程滑几下就卡住”
  // v1.67（问题225）：全屏课表同理——它有自己的滚动容器，下拉刷新的 preventDefault
  // 会把上下滑动整个拦掉，表现为「课表全屏后划不动」。全屏状态下也排除。
  const insideDialog = e => {
    const t = e.target;
    if (!t || typeof t.closest !== 'function') return false;
    if (t.closest('dialog')) return true;
    return Boolean(document.fullscreenElement && t.closest('#weeklyFullscreenArea'));
  };

  window.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || !atTop() || insideDialog(e)) return;
    startY = e.touches[0].clientY;
    pulling = true;
    pullAmount = 0;
  }, { passive: true });

  window.addEventListener('touchmove', e => {
    if (!pulling || !indicator) return;
    if (insideDialog(e)) { pulling = false; reset(); return; }
    const deltaY = e.touches[0].clientY - startY;
    if (deltaY <= 0 || !atTop()) {
      pulling = false;
      reset();
      return;
    }
    if (e.cancelable) e.preventDefault();
    pullAmount = deltaY;
    indicator.textContent = deltaY > 58 ? '松开刷新当前页面...' : '下拉刷新当前页面...';
    indicator.style.height = `${Math.min(36, Math.round(deltaY / 2))}px`;
    if (deltaY > 55) indicator.classList.add('show');
  }, { passive: false });

  const finish = () => {
    if (!pulling) { reset(); return; }
    pulling = false;
    if (pullAmount > 55) {
      // v1.61：下拉先查新版本。有新版→整页刷新加载新代码；无新版→照旧只刷当前页数据
      checkForAppUpdate({ fromPull: true }).then(updated => {
        if (!updated) {
          refreshCurrentPage();
          showToast('已刷新当前页面内容');
        }
      });
    }
    pullAmount = 0;
    reset();
  };
  window.addEventListener('touchend', finish, { passive: true });
  window.addEventListener('touchcancel', finish, { passive: true });
}

async function renderHome() {
  const sessions = (await getAll('sessions')).sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  const now = new Date();
  const startOfWeek = new Date(now);
  const day = (now.getDay() + 6) % 7;
  startOfWeek.setHours(0, 0, 0, 0);
  startOfWeek.setDate(now.getDate() - day);
  // v1.68（问题235）：本周次数按归属日期（localDate 优先）判定，跨国不漂移
  const weeklyStartStr = isoDateLocal(startOfWeek);
  const weekly = sessions.filter(s => {
    const d = sessionLocalDate(s);
    return d ? d >= weeklyStartStr : new Date(s.startedAt) >= startOfWeek;
  });
  const minutes = weekly.reduce((sum, s) => sum + (Number(s.durationSeconds) || 0), 0);
  $('weekSessions').textContent = weekly.length;
  $('weekMinutes').textContent = Math.round(minutes / 60);
  $('totalSessions').textContent = sessions.length;
  await renderBodyCard();
  const recent = $('recentSessions');
  if (!sessions.length) {
    recent.className = 'list-card empty-state';
    recent.textContent = '还没有训练记录，完成第一次训练后会显示在这里。';
    return;
  }
  recent.className = 'stack-list';
  const moodMap = await buildSessionMoodMap();
  recent.innerHTML = sessions.slice(0, 3).map(s => sessionCardHtml(s, moodMap)).join('');
}

/* ===== 身高体重卡片 / 体重曲线 ===== */
function weightPointsFrom(list, days = 0) {
  const cutoff = days ? Date.now() - days * 86400000 : 0;
  return list
    .filter(r => Number(r.weight) > 0 && new Date(r.recordedAt).getTime() >= cutoff)
    .sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt))
    .map(r => ({ label: dateLabel(r.recordedAt), value: Number(r.weight), date: r.recordedAt }));
}

function buildWeightSvg(points, withDates = false) {
  const valid = points.filter(p => Number(p.value) > 0);
  if (!valid.length) return '<div class="empty-state" style="padding:16px 6px">还没有体重记录，点「更新」添加第一条。</div>';
  const w = 340;
  const h = withDates ? 175 : 68;
  const padL = 32, padR = 12, padT = 12, padB = withDates ? 26 : 10;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const values = valid.map(p => p.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 2) {
    const mid = (max + min) / 2;
    min = mid - 1;
    max = mid + 1;
  } else {
    min -= 0.6;
    max += 0.6;
  }
  const coords = valid.map((p, idx) => ({
    ...p,
    x: valid.length === 1 ? padL + plotW / 2 : padL + (idx / (valid.length - 1)) * plotW,
    y: padT + plotH - ((p.value - min) / (max - min)) * plotH
  }));
  const line = coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const area = `${padL},${padT + plotH} ${line} ${coords[coords.length - 1].x.toFixed(1)},${padT + plotH}`;
  const grid = [max, (max + min) / 2, min].map((v, i) => {
    const y = padT + (i / 2) * plotH;
    return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3 3"></line><text x="${padL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#94a3b8">${v.toFixed(1)}</text>`;
  }).join('');
  const dots = coords.map(c => `
    <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3" fill="#2864dc"></circle>
    ${withDates ? `<text x="${c.x.toFixed(1)}" y="${(c.y - 7).toFixed(1)}" text-anchor="middle" font-size="9" fill="#1e293b">${c.value}</text><text x="${c.x.toFixed(1)}" y="${h - 7}" text-anchor="middle" font-size="9" fill="#64748b">${escapeHtml(c.label)}</text>` : ''}
  `).join('');
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="体重曲线">${grid}${valid.length > 1 ? `<polygon points="${area}" fill="#dbeafe" opacity="0.5"></polygon><polyline points="${line}" fill="none" stroke="#2864dc" stroke-width="2" stroke-linejoin="round"></polyline>` : ''}${dots}</svg>`;
}

const fmtBodyNum = value => value == null ? '—' : String(Number(value).toFixed(1)).replace(/\.0$/, '');

async function renderBodyCard() {
  const body = await getCurrentBody();
  if ($('bodyHeightVal')) $('bodyHeightVal').textContent = fmtBodyNum(body.height);
  if ($('bodyWeightVal')) $('bodyWeightVal').textContent = fmtBodyNum(body.weight);
  if ($('homeWeightChart')) $('homeWeightChart').innerHTML = buildWeightSvg(weightPointsFrom(body.list, 30), false);
}

async function openBodyStatsDialog() {
  const body = await getCurrentBody();
  $('inputHeight').value = body.height ?? '';
  $('inputWeight').value = body.weight ?? '';
  openDialog('bodyStatsDialog');
}

async function saveBodyStatsFromDialog() {
  const height = $('inputHeight').value.trim();
  const weight = $('inputWeight').value.trim();
  if (!height && !weight) { showToast('请至少填写身高或体重'); return; }
  await saveBodyStats({ height: height || null, weight: weight || null, source: 'manual' });
  closeDialog('bodyStatsDialog');
  showToast('身高体重已保存');
  await renderBodyCard();
  if (currentPage === 'data') await updateStorageStatus();
}

// v1.53（问题186）：体重详情 CSV 预加载缓存。打开详情弹窗时同步生成，
// 点击「导出 CSV 并分享」时零 await，保证安卓 navigator.share 在手势栈内执行。
const bodyDetailCsvCache = { text: '', name: '', blob: null };

const BODY_CSV_HEADER = ['记录日期', '身高cm', '体重kg', '来源'];

async function openBodyDetailDialog() {
  const body = await getCurrentBody();
  const points = weightPointsFrom(body.list);
  $('bodyDetailChart').innerHTML = buildWeightSvg(points, true);
  const rows = body.list.slice(0, 60).map(r => `<div style="margin-top:5px"><b>${escapeHtml(dateLabel(r.recordedAt))}</b> · 身高 ${fmtBodyNum(r.height)}cm · 体重 ${fmtBodyNum(r.weight)}kg${r.source === 'run' ? '（跑步打卡同步）' : ''}</div>`).join('');
  $('bodyDetailList').innerHTML = `<b>历史记录（共 ${body.list.length} 条）</b><br>${rows || '暂无记录'}`;

  // 预生成 CSV（含全部历史记录，不只前 60 条）
  const csvRows = [BODY_CSV_HEADER];
  body.list.forEach(r => csvRows.push([
    dateLabel(r.recordedAt),
    r.height ?? '',
    r.weight ?? '',
    r.source === 'run' ? '跑步打卡同步' : '手动记录'
  ]));
  bodyDetailCsvCache.text = csvSerialize(csvRows);
  bodyDetailCsvCache.name = `fitlog-身高体重-${new Date().toISOString().slice(0, 10)}.csv`;
  bodyDetailCsvCache.blob = makeCsvBlob(bodyDetailCsvCache.text);

  openDialog('bodyDetailDialog');
}

// 导出体重 CSV 并调起系统分享（同步，无 await）
function exportBodyDetailCsv() {
  const { text, name, blob } = bodyDetailCsvCache;
  if (!text || !blob) { showToast('暂无体重记录可导出'); return; }
  shareText(text, 'FitLog 身高体重记录', [{ blob, name }],
    () => downloadFile(name, blob, 'text/csv;charset=utf-8'));
}

const fmtPlainNum = value => value == null || value === '' ? '—' : String(Number(value));

// v2.03（需求311/312/314）：动作重量参数，单位 kg，0 表示自重。
// 课程动作项 item.weight 为每个动作独立设置；缺失（旧数据）按 0 处理。
function normalizeWeight(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(999, Math.round(n * 100) / 100);
}
function weightLabel(value) {
  const n = normalizeWeight(value);
  return n > 0 ? `${String(n)}kg` : '自重';
}
// 课程项/训练项的重量展示：纯视频动作沿用视频自身的负重统计口径，其余取 item.weight
function itemWeightLabel(item) {
  const ex = item?.exercise;
  if (ex?.pureVideo) {
    const vs = ex.videoStats || {};
    return vs.weightMode === 'weighted' ? `负重 ${fmtPlainNum(vs.weightKg ?? 0)}kg` : '自重';
  }
  return weightLabel(item?.weight);
}

// 关联到训练记录的心情：按 sessionId 取最早一条（一次训练只记一次）
async function buildSessionMoodMap() {
  const notes = await getAll('moodNotes');
  const map = new Map();
  [...notes].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).forEach(n => {
    if (n.sessionId && !map.has(n.sessionId)) map.set(n.sessionId, n.content);
  });
  return map;
}

function sessionCardHtml(s, moodMap = null) {
  const mood = moodMap?.get(s.id);
  const moodBtnLabel = mood ? '修改心情' : '补记心情';
  // v1.94（需求292）：「改日期」仅对手动打卡记录开放；FitLog 训练记录的时间由系统按实际训练写入，不允许修改
  const dateBtn = s.kind === 'checkin'
    ? `<button class="small-btn" data-session-date="${escapeHtml(s.id)}">改日期</button>`
    : '';
  const actions = `<div class="card-actions"><button class="small-btn" data-session-detail="${escapeHtml(s.id)}">查看详情</button>${dateBtn}<button class="small-btn" data-session-mood="${escapeHtml(s.id)}">${moodBtnLabel}</button><button class="small-btn danger-text" data-session-delete="${escapeHtml(s.id)}">删除记录</button></div>`;
  const moodHtml = mood ? `<div class="session-mood">心情记录：${escapeHtml(mood)}</div>` : '';
  if (s.kind === 'checkin') {
    const c = s.checkin || {};
    const mins = fmtPlainNum(c.minutes ?? Math.round((s.durationSeconds || 0) / 60));
    const meta = s.checkinType === 'run'
      ? `${mins} 分钟 · ${fmtPlainNum(c.distanceKm)} 公里${c.heartRate ? ` · 心率 ${c.heartRate}` : ''}`
      : `${fmtPlainNum(c.sets)} 组 × ${fmtPlainNum(c.reps)} 次 · ${mins} 分钟 · ${weightLabel(c.weightKg)}`;
    const detail = s.checkinType === 'run'
      ? `身高 ${fmtBodyNum(c.height)}cm · 体重 ${fmtBodyNum(c.weight)}kg`
      : escapeHtml(c.note || '自定义运动打卡');
    return `<article class="item-card"><div class="session-date">${escapeHtml(dateLabel(s.startedAt))} <span class="tag">打卡</span></div><div class="session-title">${escapeHtml(s.planName || '运动打卡')}</div><div class="session-meta">${meta}</div><div class="session-exercises">${detail}</div>${checkinImagesHtml(s.images)}${moodHtml}${actions}</article>`;
  }
  const names = (s.exercises || []).map(e => e.name).join('、');
  // v1.67（问题232）：做不动了跳过休息的组数，在运动记录卡片上可见
  const gaveUpCount = (s.exercises || []).reduce((n, e) => n + (e.sets || []).filter(x => x && x.gaveUp).length, 0);
  const gaveUpHtml = gaveUpCount ? `<div class="session-meta">做不动了跳过休息 ${gaveUpCount} 组</div>` : '';
  return `<article class="item-card"><div class="session-date">${escapeHtml(dateLabel(s.startedAt))}</div><div class="session-title">${escapeHtml(s.planName || '自由训练')}</div><div class="session-meta">${Math.round((s.durationSeconds || 0) / 60)} 分钟 · ${(s.exercises || []).length} 个动作</div><div class="session-exercises">${escapeHtml(names || '无动作明细')}</div>${gaveUpHtml}${moodHtml}${actions}</article>`;
}

// 打卡截图的缩略图 HTML（卡片/详情共用），点击放大
function checkinImagesHtml(images) {
  if (!Array.isArray(images) || !images.length) return '';
  return `<div class="session-photos">${images.map((src, i) =>
    `<img src="${src}" alt="运动截图${i + 1}" data-session-photo="${escapeHtml(src)}" class="session-photo-thumb">`).join('')}</div>`;
}

/* ===== 运动打卡 ===== */
let draftCheckinImages = []; // 本次打卡待保存的截图（压缩后的 dataURL）

// 压缩图片为 dataURL：最长边限制 1400px，JPEG 质量 0.72，控制 IndexedDB 与导出体积
function compressImageToDataUrl(file, maxSide = 1400, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片解析失败'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function renderCheckinPhotoPreview() {
  const box = $('checkinPhotoPreview');
  if (!box) return;
  box.innerHTML = draftCheckinImages.map((src, i) =>
    `<div class="checkin-photo-item"><img src="${src}" alt="截图${i + 1}" data-checkin-photo-view="${i}"><button type="button" class="photo-remove" data-checkin-photo-remove="${i}" title="移除">×</button></div>`
  ).join('');
}

async function handleCheckinPhotos(event) {
  const files = [...(event.target.files || [])];
  if (!files.length) return;
  const room = Math.max(0, 3 - draftCheckinImages.length);
  if (room <= 0) { showToast('最多上传 3 张截图'); event.target.value = ''; return; }
  let added = 0;
  for (const file of files.slice(0, room)) {
    try {
      const dataUrl = await compressImageToDataUrl(file);
      draftCheckinImages.push(dataUrl);
      added++;
    } catch (e) { showToast('有图片处理失败，已跳过'); }
  }
  event.target.value = '';
  renderCheckinPhotoPreview();
  if (added) showToast(`已添加 ${added} 张截图`);
}

async function openCheckinDialog() {
  const body = await getCurrentBody();
  $('checkinHeight').value = body.height ?? '';
  $('checkinWeight').value = body.weight ?? '';
  $('checkinType').value = 'run';
  // v1.87（需求284）：打卡归属日期默认今天，可手动改成实际运动当天，课表按它打勾
  const ldField = $('checkinLocalDate');
  if (ldField) ldField.value = isoDateLocal(new Date());
  $('checkinPhotos').value = '';
  draftCheckinImages = [];
  renderCheckinPhotoPreview();
  toggleCheckinFields();
  openDialog('checkinDialog');
}

function toggleCheckinFields() {
  const isRun = $('checkinType').value === 'run';
  $('checkinRunFields').classList.toggle('hidden', !isRun);
  $('checkinOtherFields').classList.toggle('hidden', isRun);
}

async function saveCheckin() {
  const type = $('checkinType').value;
  const stamped = nowIso();
  // v1.68（问题235）：记下打卡当时的本地日历日，跨国也不漂移
  // v1.87（需求284）：允许手动指定归属日期；空值/非法值回退今天。课表打勾按此日期判定。
  const pickedDate = ($('checkinLocalDate')?.value || '').trim();
  const localDateField = /^\d{4}-\d{2}-\d{2}$/.test(pickedDate) ? pickedDate : isoDateLocal(new Date());
  const session = { id: makeId(), kind: 'checkin', checkinType: type, startedAt: stamped, localDate: localDateField, endedAt: stamped, exercises: [] };

  if (type === 'run') {
    const hasImages = draftCheckinImages.length > 0;
    const minutes = Number($('checkinMinutes').value);
    const distance = Number($('checkinDistance').value);
    // v1.39：上传了运动截图后，时间与距离可留空（由截图提供数据）
    if (!hasImages && !(minutes > 0)) { showToast('请填写跑步时间，或上传运动截图'); return; }
    if (!hasImages && !(distance > 0)) { showToast('请填写跑步距离，或上传运动截图'); return; }
    const height = $('checkinHeight').value.trim();
    const weight = $('checkinWeight').value.trim();
    const heartRate = $('checkinHeartRate').value.trim();
    if (height || weight) await saveBodyStats({ height: height || null, weight: weight || null, source: 'run' });
    session.planName = '跑步打卡';
    session.durationSeconds = Math.round(minutes * 60);
    session.checkin = {
      minutes: minutes > 0 ? minutes : null,
      distanceKm: distance > 0 ? distance : null,
      height: height ? Number(height) : null,
      weight: weight ? Number(weight) : null,
      heartRate: heartRate ? Number(heartRate) : null
    };
  } else {
    const name = $('checkinName').value.trim();
    if (!name) { showToast('请填写运动名称'); return; }
    const sets = clampInt($('checkinSets').value, 1, 99, 3);
    const reps = clampInt($('checkinReps').value, 1, 9999, 20);
    const minutes = Math.max(0, Number($('checkinDurationMin').value) || 0);
    const weightKg = Math.max(0, Number($('checkinWeightKg').value) || 0);
    const note = $('checkinNote').value.trim();
    session.planName = name;
    session.durationSeconds = Math.round(minutes * 60);
    session.checkin = { name, sets, reps, minutes, weightKg, note };
  }

  if (draftCheckinImages.length) session.images = draftCheckinImages.slice();
  await put('sessions', session);
  closeDialog('checkinDialog');
  draftCheckinImages = [];
  showToast('打卡已保存到运动记录');
  await renderHome();
  if (currentPage === 'history') await renderHistory();
}

// 动作库与编辑
async function renderExercises() {
  syncSearchClearState('exerciseSearch');
  await populateCategorySelects();
  const all = await getAll('exercises');
  const query = $('exerciseSearch').value.trim().toLowerCase();
  const muscle = $('muscleFilter').value;
  const filtered = sortExercisesForDisplay(all
    .filter(e => (muscle === '全部' || e.muscle === muscle) && (!query || `${e.name} ${e.muscle} ${e.notes || ''} ${e.cue || ''}`.toLowerCase().includes(query))));

  $('exerciseList').innerHTML = filtered.length
    ? filtered.map(e => {
        const hasTempo = Array.isArray(e.tempoPhases) && e.tempoPhases.length > 0;
        const hasVideo = Boolean(e.videoBlob || e.videoUrl);
        return `<article class="item-card">
          <div class="item-top">
            <div>
              <h3>${escapeHtml(e.name)}</h3>
              <span class="tag">${escapeHtml(e.muscle)}</span>
              <span class="tag">${typeLabel(e.type)}</span>
              ${e.pureVideo ? `<span class="tag amber">纯视频跟练</span>` : ''}
              ${(e.leftRight || e.type === 'side') ? `<span class="tag amber">左右分步</span>` : ''}
              ${hasTempo ? `<span class="tag green">节拍引导(${e.tempoPhases.length}段)</span>` : ''}
              ${hasVideo ? `<span class="tag amber">含视频</span>` : ''}
            </div>
          </div>
          <p>${escapeHtml(e.notes || '暂无动作要领')}</p>
          <div class="card-actions">
            <button class="small-btn blue" data-exercise-detail="${escapeHtml(e.id)}">详情与历史</button>
            <button class="small-btn" data-edit-exercise="${escapeHtml(e.id)}">编辑</button>
            <button class="small-btn" data-delete-exercise="${escapeHtml(e.id)}">删除</button>
            <button class="small-btn blue" data-single-train="${escapeHtml(e.id)}">单动作训练</button>
          </div>
        </article>`;
      }).join('')
    : '<div class="list-card empty-state">没有找到动作。点击右上角“＋ 添加”创建自己的动作。</div>';
}

// v1.60（问题209）：记录类型不再有「左右侧型」——左右侧由独立「左右分步」开关决定；
// 计数/计时各自可与左右分步组合。旧数据 type='side' 兼容显示为次数型（配合左右分步标签）。
function typeLabel(type) {
  return ({ reps: '次数型', weight: '负重型', time: '时间型', side: '次数型' })[type] || '次数型';
}

function setVideoPreviewSrc(src) {
  if (draftVideoObjectUrl) {
    URL.revokeObjectURL(draftVideoObjectUrl);
    draftVideoObjectUrl = null;
  }
  const wrap = $('exerciseVideoPreviewWrap');
  const video = $('exerciseVideoPreview');
  if (!src) {
    video.removeAttribute('src');
    wrap.classList.add('hidden');
    return;
  }
  // v1.58（问题200）：视频元数据加载后自动读真实时长回填输入框，避免沿用默认 300 秒
  // 导致课程预计用时虚高。用 once 监听，读到的秒数向上取整。
  video.onloadedmetadata = () => {
    const d = Math.round(Number(video.duration) || 0);
    if (d > 0 && $('exercisePureVideo')?.checked && $('videoStatDuration')) {
      $('videoStatDuration').value = d;
    }
  };
  if (src instanceof Blob) {
    draftVideoObjectUrl = URL.createObjectURL(src);
    video.src = draftVideoObjectUrl;
  } else {
    video.src = src;
  }
  wrap.classList.remove('hidden');
}

function applyPureVideoMode() {
  const isPure = Boolean($('exercisePureVideo')?.checked);
  const statsBox = $('videoStatsBox');
  if (statsBox) statsBox.classList.toggle('hidden', !isPure);
  // 纯视频默认 10 秒、普通默认 5 秒；仅当当前仍是另一模式的默认值时才自动切换
  const prepEl = $('exPrepSeconds');
  if (prepEl) {
    const v = clampInt(prepEl.value, 0, 30, 5);
    if (isPure && v === 5) prepEl.value = 10;
    else if (!isPure && v === 10) prepEl.value = 5;
  }
  const ids = [
    'exerciseType', 'exerciseLeftRight', 'tempoPresetSelect', 'addTempoPhaseBtn',
    'exerciseNotes', 'exerciseCue'
  ];
  ids.forEach(id => {
    const el = $(id);
    if (el) el.disabled = isPure;
  });
  const boxIds = ['tempoPresetSelect'];
  boxIds.forEach(id => {
    const box = $(id)?.closest('.form-section-box');
    if (box) box.classList.toggle('disabled-group', isPure);
  });
}

function renderTempoPhaseEditor(phases = []) {
  const list = $('tempoPhaseList');
  if (!phases.length) {
    list.innerHTML = '<div class="empty-state" style="padding:10px">未设置呼吸节拍，训练时将自由完成每组。可从上方选模板或点击下方添加阶段。</div>';
    return;
  }
  list.innerHTML = phases.map((p, idx) => {
    const color = tempoPaletteColor(p.color);
    return `
    <div class="tempo-phase-row" data-phase-idx="${idx}">
      <input type="text" class="tp-label" value="${escapeHtml(p.label || '')}" placeholder="如：吸气-向下">
      <div class="tp-color-palette" title="节拍颜色（红/黄/绿，与默认动作一致）">
        ${TEMPO_PALETTE.map(c => `<button type="button" class="tp-color-chip${c.color === color ? ' selected' : ''}" data-tp-color="${c.color}" title="${c.label}" aria-label="${c.label}" style="background:${c.color}"></button>`).join('')}
      </div>
      <span class="stepper tp-sec-stepper"><button type="button" data-step-btn="-1" title="减少1秒">−</button><input type="number" class="tp-sec" min="0.5" max="120" step="0.5" value="${clampSeconds(p.seconds, 0.5, 120, 3)}" title="持续秒数（加减按整秒，可手动填 0.5）"><button type="button" data-step-btn="1" title="增加1秒">＋</button></span>
      <button type="button" class="tempo-del-btn" data-remove-phase="${idx}" title="删除阶段">×</button>
    </div>`;
  }).join('');
}

function collectTempoPhasesFromEditor() {
  const rows = Array.from($('tempoPhaseList').querySelectorAll('.tempo-phase-row'));
  return rows.map(row => {
    const label = row.querySelector('.tp-label')?.value.trim() || '节拍阶段';
    const seconds = clampSeconds(row.querySelector('.tp-sec')?.value, 0.5, 120, 3);
    const picked = row.querySelector('.tp-color-palette .tp-color-chip.selected')?.dataset.tpColor || '';
    const color = tempoPaletteColor(picked);
    return { label, seconds, color, voice: label };
  });
}

async function openExerciseEditor(exercise = null) {
  await populateCategorySelects(exercise?.muscle || '臀腿');
  $('exerciseDialogTitle').textContent = exercise ? '编辑动作' : '添加动作';
  $('exerciseId').value = exercise?.id || '';
  $('exerciseName').value = exercise?.name || '';
  $('exerciseMuscle').value = exercise?.muscle || $('exerciseMuscle').value;
  // v1.60（问题209）：去掉「左右侧型」选项；旧数据 type='side' 打开时归一为次数型，
  // 并据此勾上「左右分步」，保证编辑保存后不丢左右侧（type 与 leftRight 两个维度彻底分开）。
  const legacySide = exercise?.type === 'side';
  $('exerciseType').value = legacySide ? 'reps' : (exercise?.type || 'reps');
  $('exerciseLeftRight').checked = Boolean(exercise?.leftRight) || legacySide;
  $('exerciseVideoFile').value = '';
  $('exerciseVideoUrl').value = exercise?.videoUrl || '';
  draftExerciseVideoBlob = exercise?.videoBlob || null;

  if (draftExerciseVideoBlob) {
    setVideoPreviewSrc(draftExerciseVideoBlob);
  } else if (exercise?.videoUrl) {
    setVideoPreviewSrc(exercise.videoUrl);
  } else {
    setVideoPreviewSrc(null);
  }

  $('exerciseNotes').value = exercise?.notes || '';
  $('exerciseCue').value = exercise?.cue || '';
  const pureVideo = Boolean(exercise?.pureVideo);
  $('exercisePureVideo').checked = pureVideo;
  $('exPrepSeconds').value = exercise?.prepSeconds ?? (pureVideo ? 10 : 5);
  const vs = exercise?.videoStats || {};
  $('videoStatDuration').value = vs.durationSeconds ?? 300;
  $('videoStatSets').value = vs.sets ?? 1; // v1.59（问题201）：纯视频默认组数 1
  $('videoStatWeightMode').value = vs.weightMode || 'self';
  $('videoStatWeightKg').value = vs.weightKg ?? 0;
  $('videoStatNote').value = vs.note || '';
  applyPureVideoMode();
  $('tempoPresetSelect').value = '';
  renderTempoPhaseEditor(exercise?.tempoPhases || []);
  openDialog('exerciseDialog');
}

async function saveExercise(event) {
  event.preventDefault();
  if (savingExercise) return;
  const name = $('exerciseName').value.trim();
  if (!name) {
    showToast('请填写动作名称');
    $('exerciseName').focus();
    return;
  }

  const saveBtn = $('saveExerciseBtn');
  savingExercise = true;
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中…'; }
  try {
    const id = $('exerciseId').value || makeId();
    const old = (await getAll('exercises')).find(e => e.id === id);
    const muscle = await addCustomCategory($('exerciseMuscle').value);
    // v1.60（问题209）：类型只取次数/负重/时间三种，左右侧由 leftRight 独立表达。
    let type = $('exerciseType').value;
    if (!['reps', 'weight', 'time'].includes(type)) type = 'reps';
    const videoUrl = $('exerciseVideoUrl').value.trim();
    const isPure = Boolean($('exercisePureVideo')?.checked);

    await put('exercises', {
      id,
      name,
      muscle,
      type,
      leftRight: Boolean($('exerciseLeftRight')?.checked),
      notes: $('exerciseNotes').value.trim(),
      cue: $('exerciseCue').value.trim(),
      prepSeconds: clampInt($('exPrepSeconds').value, 0, 30, 5),
      // v1.26：默认目标参数自动带出；v1.46：纯视频动作默认 1组 / 1次 / 休息30秒
      defaultTarget: old?.defaultTarget || (isPure ? {
        sets: 1,
        target: 1,
        weight: 0,
        restSeconds: 30
      } : {
        sets: 3,
        target: type === 'time' ? 30 : 12,
        weight: 0,
        restSeconds: 40
      }),
      pureVideo: isPure,
      videoStats: isPure ? {
        durationSeconds: clampInt($('videoStatDuration').value, 1, 7200, 300),
        sets: clampInt($('videoStatSets').value, 1, 20, 1), // v1.59（问题201）：纯视频默认组数 1
        weightMode: $('videoStatWeightMode').value === 'weighted' ? 'weighted' : 'self',
        weightKg: Math.max(0, Number($('videoStatWeightKg').value) || 0),
        note: $('videoStatNote').value.trim()
      } : null,
      tempoPhases: isPure ? [] : collectTempoPhasesFromEditor(),
      videoUrl,
      videoBlob: draftExerciseVideoBlob || null,
      createdAt: old?.createdAt || nowIso(),
      builtIn: false
    });

    closeDialog('exerciseDialog');
    await renderExercises();
    // 若从课程编辑里点「编辑动作」进来，保存后同步刷新课程动作选择列表
    const planDialog = $('planDialog');
    if (planDialog && planDialog.open && typeof renderPlanEditorLists === 'function') {
      await renderPlanEditorLists();
    }
    // v1.58（问题199）：动作（尤其视频时长）改了以后，课程列表与已打开的课程详情的预计用时
    // 必须同步重算。renderPlans 每次都按最新 exerciseMap 调 estimatePlanMinutes，重渲染即可。
    if (typeof renderPlans === 'function' && $('planList')) await renderPlans();
    const detailDialog = $('planDetailDialog');
    if (detailDialog && detailDialog.open && typeof showPlanDetail === 'function' && detailDialog.dataset.planId) {
      await showPlanDetail(detailDialog.dataset.planId);
    }
    showToast('动作已保存');
  } catch (error) {
    console.error(error);
    showToast(`保存失败：${error?.message || '请稍后重试'}`);
  } finally {
    savingExercise = false;
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '保存动作'; }
  }
}

// 汇总单个动作的全部历史记录（按时间升序），详情趋势图与单动作 CSV 共用
function collectExerciseHistoryRecords(sessions, exerciseId) {
  const records = [];
  [...sessions].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt)).forEach(s => {
    (s.exercises || []).forEach(e => {
      if (e.exerciseId !== exerciseId || !Array.isArray(e.sets) || !e.sets.length) return;
      const sets = e.sets;
      const sum = key => sets.reduce((total, set) => total + (Number(set[key]) || 0), 0);
      const leftReps = sum('leftReps');
      const rightReps = sum('rightReps');
      const volume = sets.reduce((acc, set) => {
        const count = (Number(set.reps) || 0) + (Number(set.leftReps) || 0) + (Number(set.rightReps) || 0) || 1;
        const w = Number(set.weightKg) || 0;
        return acc + (w > 0 ? count * w : 0);
      }, 0);
      records.push({
        date: s.startedAt,
        planName: s.planName || (s.kind === 'checkin' ? '运动打卡' : '自由训练'),
        setsCount: sets.length,
        totalReps: sum('reps') + leftReps + rightReps,
        leftReps,
        rightReps,
        totalSecs: sum('durationSeconds'),
        maxWeight: Math.max(0, ...sets.map(st => Number(st.weightKg) || 0)),
        volume,
        sets
      });
    });
  });
  return records;
}

// 动作详情 + 历史记录与趋势图
async function showExerciseDetail(id, tab = 'info', chartMetric = 'primary') {
  const exercise = (await getAll('exercises')).find(e => e.id === id);
  if (!exercise) return;
  activeDetailExerciseId = id;
  activeDetailTab = tab;
  activeChartMetric = chartMetric;

  $('detailTitle').textContent = exercise.name;
  $('detailTabs').classList.remove('hidden');
  $('detailTabs').querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.detailTab === activeDetailTab);
  });

  if (detailVideoObjectUrl) {
    URL.revokeObjectURL(detailVideoObjectUrl);
    detailVideoObjectUrl = null;
  }

  if (activeDetailTab === 'info') {
    let videoHtml = '';
    if (exercise.videoBlob) {
      detailVideoObjectUrl = URL.createObjectURL(exercise.videoBlob);
      videoHtml = `<div class="detail-line"><b>教学视频</b><br><video class="detail-video" controls playsinline loop src="${detailVideoObjectUrl}"></video></div>`;
    } else if (exercise.videoUrl) {
      videoHtml = `<div class="detail-line"><b>教学视频</b><br><video class="detail-video" controls playsinline loop src="${escapeHtml(exercise.videoUrl)}"></video></div>`;
    }
    const tempoHtml = (exercise.tempoPhases && exercise.tempoPhases.length)
      ? `<div class="detail-line"><b>节拍节奏（起势准备 ${exercise.prepSeconds ?? 5} 秒）</b><br>${exercise.tempoPhases.map((p, i) => `${i + 1}. ${escapeHtml(p.label)}（${p.seconds}秒）`).join('<br>')}<br>训练时滴声按设定的节拍间隔响（整数节拍每秒、小数节拍按节拍步长），每完成一次报一个数。</div>`
      : `<div class="detail-line"><b>起势准备</b>：${exercise.prepSeconds ?? 5} 秒</div>`;

    $('detailContent').innerHTML = `
      <div class="detail-line"><b>模式：</b>${exercise.pureVideo ? '纯视频跟练（记录时长与负重）' : `${typeLabel(exercise.type)} · 常规训练`}</div>
      <div class="detail-line"><b>分类：</b>${escapeHtml(exercise.muscle)} <b>类型：</b>${typeLabel(exercise.type)}</div>
      ${videoHtml}
      <div class="detail-line"><b>动作要领</b><br>${escapeHtml(exercise.notes || '暂无')}</div>
      <div class="detail-line"><b>专属语音提示</b><br>${escapeHtml(exercise.cue || '暂无')}</div>
      ${tempoHtml}
    `;
  } else {
    const records = collectExerciseHistoryRecords(await getAll('sessions'), id);

    const hasWeightData = records.some(r => r.maxWeight > 0 || r.volume > 0);
    const chartPoints = records.map(r => {
      if (activeChartMetric === 'weight') {
        return { label: shortDateLabel(r.date), value: hasWeightData ? (r.volume > 0 ? r.volume : r.maxWeight) : (r.totalReps || r.totalSecs) };
      }
      return { label: shortDateLabel(r.date), value: r.totalReps > 0 ? r.totalReps : r.totalSecs };
    });

    const metricTitle = activeChartMetric === 'weight'
      ? (hasWeightData ? '训练容量/最大重量趋势' : '单次完成量趋势')
      : (records.some(r => r.totalReps > 0) ? '单次总次数趋势' : '单次累计时长（秒）趋势');

    const svgChart = buildSvgChart(chartPoints);
    const recentFirst = [...records].reverse();

    $('detailContent').innerHTML = `
      <div class="chart-card">
        <div class="chart-header">
          <span><b>${metricTitle}</b></span>
          <div class="chart-mode-btns">
            <button type="button" class="chart-mode-btn ${activeChartMetric === 'primary' ? 'active' : ''}" data-chart-metric="primary">次数/时长</button>
            <button type="button" class="chart-mode-btn ${activeChartMetric === 'weight' ? 'active' : ''}" data-chart-metric="weight">负重/容量</button>
          </div>
        </div>
        ${svgChart}
      </div>
      <div class="detail-export-row"><button type="button" class="small-btn blue" data-export-exercise-history="1">导出并分享该历史数据</button></div>
      <div class="detail-line"><b>历史完成明细（共 ${records.length} 次）</b><br>${
        recentFirst.length
          ? recentFirst.slice(0, 12).map(r => {
              const setDesc = r.sets.map(st => {
                const base = st.leftReps != null ? `左${st.leftReps}/右${st.rightReps}次` : st.reps != null ? `${st.reps}次` : `${st.durationSeconds}秒`;
                return `${base}${st.weightKg ? `(${st.weightKg}kg)` : ''}`;
              }).join(' · ');
              return `<div style="margin-top:6px"><b>${escapeHtml(dateLabel(r.date))}</b> · ${r.setsCount}组<br><span style="color:#64748b">${escapeHtml(setDesc)}</span></div>`;
            }).join('')
          : '暂无该动作的训练记录'
      }</div>
    `;
  }

  openDialog('detailDialog');
}

function buildSvgChart(points) {
  if (!points.length) {
    return '<div class="empty-state" style="padding:26px 8px">暂无历史数据，完成训练后自动生成趋势图</div>';
  }
  const sliced = points.slice(-10);
  const w = 360;
  const h = 140;
  const padL = 28;
  const padR = 14;
  const padT = 16;
  const padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxVal = Math.max(1, ...sliced.map(p => p.value));

  const coords = sliced.map((p, idx) => {
    const x = sliced.length === 1 ? padL + plotW / 2 : padL + (idx / (sliced.length - 1)) * plotW;
    const y = padT + plotH - (p.value / maxVal) * plotH;
    return { ...p, x, y };
  });

  const polylinePts = coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const barsHtml = coords.map(c => {
    const barW = Math.min(22, Math.max(8, plotW / (sliced.length * 1.8)));
    const barH = Math.max(2, (c.value / maxVal) * plotH);
    return `<rect x="${(c.x - barW / 2).toFixed(1)}" y="${(padT + plotH - barH).toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="4" fill="#dbeafe"></rect>`;
  }).join('');

  const dotsHtml = coords.map(c => `
    <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.5" fill="#2864dc"></circle>
    <text x="${c.x.toFixed(1)}" y="${(c.y - 6).toFixed(1)}" text-anchor="middle" font-size="9" fill="#1e293b">${c.value}</text>
    <text x="${c.x.toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="9" fill="#64748b">${escapeHtml(c.label)}</text>
  `).join('');

  return `<svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="训练趋势图">
    <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#e2e8f0" stroke-width="1"></line>
    <text x="4" y="${padT + 4}" font-size="8" fill="#94a3b8">${maxVal}</text>
    <text x="4" y="${padT + plotH}" font-size="8" fill="#94a3b8">0</text>
    ${barsHtml}
    <polyline fill="none" stroke="#2864dc" stroke-width="2" points="${polylinePts}"></polyline>
    ${dotsHtml}
  </svg>`;
}

// ===== v1.76（问题250/251）：训练统计柱状图 =====
let statsMetric = 'time';   // 'time'（分钟） | 'count'（次）
let statsPeriod = 'day';    // 'day' | 'week' | 'month' | 'year'
let statsPeriodOffset = 0;  // v1.77（需求4）：周期翻页偏移，0=最近一段，负数=更早的一段
let weekStatsMetric = 'count'; // v1.79（需求270）：本周快捷统计的指标 'time' | 'count'
let weekStatsOffset = 0;       // v1.79（需求270）：本周统计周偏移，0=本周，负数=更早的周

// 一条训练记录归属到哪个统计桶（沿用 localDate，跨国不漂移）
function statBucketKey(dateStr, period) {
  if (!dateStr || dateStr.length < 10) return '';
  const day = dateStr.slice(0, 10);
  if (period === 'day') return day;
  if (period === 'week') return mondayOfDate(new Date(`${day}T00:00:00`));
  if (period === 'month') return day.slice(0, 7);
  return day.slice(0, 4);
}

// 生成统计桶（从旧到新）。v1.77（需求4）：offset 为翻页偏移，0=最近一段，负数=更早的一段。
function statBucketList(period, count, offset = 0) {
  const now = new Date();
  const list = [];
  const shift = offset * count; // 每翻一页整体移动 count 个桶
  if (period === 'day') {
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    base.setDate(base.getDate() + shift);
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(base);
      d.setDate(d.getDate() - i);
      const key = isoDateLocal(d);
      list.push({ key, label: String(d.getDate()), full: shortDate(key) });
    }
  } else if (period === 'week') {
    const mon = addDaysToDate(mondayOfDate(now), shift * 7);
    for (let i = count - 1; i >= 0; i--) {
      const key = addDaysToDate(mon, -7 * i);
      list.push({ key, label: shortDate(key), full: `${shortDate(key)}周` });
    }
  } else if (period === 'month') {
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i + shift, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      list.push({ key, label: `${d.getMonth() + 1}月`, full: `${d.getFullYear()}年${d.getMonth() + 1}月` });
    }
  } else {
    for (let i = count - 1; i >= 0; i--) {
      const y = now.getFullYear() - i + shift;
      list.push({ key: String(y), label: String(y), full: `${y}年` });
    }
  }
  return list;
}

function statPointsFrom(sessions, buckets, period, metric) {
  const acc = new Map(buckets.map(b => [b.key, { count: 0, seconds: 0 }]));
  sessions.forEach(s => {
    const key = statBucketKey(sessionLocalDate(s), period);
    const cell = acc.get(key);
    if (!cell) return;
    cell.count += 1;
    cell.seconds += Number(s.durationSeconds) || 0;
  });
  return buckets.map(b => {
    const cell = acc.get(b.key);
    const minutes = Math.round(cell.seconds / 60);
    return { ...b, count: cell.count, minutes, value: metric === 'time' ? minutes : cell.count };
  });
}

// 纯柱状图（不截断，柱数多时标签隔一个显示）
function buildStatBars(points, unit) {
  if (!points.length) return '<div class="empty-state" style="padding:26px 8px">暂无训练记录</div>';
  const w = 360, h = 190;
  const padL = 30, padR = 10, padT = 18, padB = 30;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const maxVal = Math.max(1, ...points.map(p => p.value));
  const slot = plotW / points.length;
  const barW = Math.min(26, Math.max(6, slot * 0.62));
  const bars = points.map((p, i) => {
    const bh = p.value > 0 ? Math.max(2, (p.value / maxVal) * plotH) : 0;
    const x = padL + slot * i + (slot - barW) / 2;
    const y = padT + plotH - bh;
    const valText = p.value > 0
      ? `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" font-size="8" fill="#1e293b">${p.value}</text>` : '';
    const label = (points.length <= 8 || i % 2 === 0)
      ? `<text x="${(padL + slot * i + slot / 2).toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="8" fill="#64748b">${escapeHtml(p.label)}</text>` : '';
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="#2864dc"></rect>${valText}${label}`;
  }).join('');
  return `<svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="训练统计柱状图">
    <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#e2e8f0" stroke-width="1"></line>
    <text x="2" y="${padT + 4}" font-size="8" fill="#94a3b8">${maxVal}${unit}</text>
    <text x="2" y="${padT + plotH}" font-size="8" fill="#94a3b8">0</text>
    ${bars}
  </svg>`;
}

const STAT_PERIOD_LABELS = { day: '日', week: '周', month: '月', year: '年' };
const STAT_PERIOD_COUNTS = { day: 14, week: 8, month: 6, year: 6 };

async function openStatsDialog(metric) {
  if (metric === 'time' || metric === 'count') statsMetric = metric;
  statsPeriodOffset = 0; // v1.77（需求4）：每次打开回到最近一段
  await renderStatsDialog();
  openDialog('statsDialog');
}

async function renderStatsDialog() {
  const sessions = await getAll('sessions');
  const count = STAT_PERIOD_COUNTS[statsPeriod];
  const buckets = statBucketList(statsPeriod, count, statsPeriodOffset);
  const points = statPointsFrom(sessions, buckets, statsPeriod, statsMetric);
  const unit = statsMetric === 'time' ? '分钟' : '次';
  // v1.77（需求4）：标题带上当前周期范围，「◀ 上一个 / ▶ 下一个」切换
  const rangeText = points.length ? `${points[0].full} ~ ${points[points.length - 1].full}` : '';
  const pageText = statsPeriodOffset === 0 ? '' : `（往前 ${-statsPeriodOffset} 页）`;
  $('statsChartTitle').textContent = `${statsMetric === 'time' ? '时间' : '次数'}趋势 · ${rangeText}${pageText}`;
  const total = points.reduce((sum, p) => sum + p.value, 0);
  $('statsTotal').textContent = `合计 ${total} ${unit}`;
  $('statsChart').innerHTML = buildStatBars(points, unit);
  document.querySelectorAll('[data-stats-metric]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.statsMetric === statsMetric);
  });
  document.querySelectorAll('[data-stats-period]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.statsPeriod === statsPeriod);
  });
  // 下一页（往更新方向）到最近一段就禁用
  const nextBtn = document.querySelector('[data-stats-period-nav="next"]');
  if (nextBtn) nextBtn.disabled = statsPeriodOffset >= 0;
}

// v1.77（需求4）：◀ 上一个周期（更早）/ ▶ 下一个周期（更新，最多回到最近一段）
async function shiftStatsPeriod(dir) {
  if (dir === 'prev') statsPeriodOffset -= 1;
  else statsPeriodOffset = Math.min(0, statsPeriodOffset + 1);
  await renderStatsDialog();
}

async function openWeekStatsDialog(metric) {
  if (metric === 'time' || metric === 'count') weekStatsMetric = metric;
  weekStatsOffset = 0; // 每次从快捷卡片进入回到本周
  await renderWeekStatsDialog();
  openDialog('weekStatsDialog');
}

async function renderWeekStatsDialog() {
  const mode = weekStatsMetric;
  const sessions = await getAll('sessions');
  const mon = addDaysToDate(mondayOfDate(new Date()), weekStatsOffset * 7);
  const names = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const buckets = names.map((name, i) => {
    const key = addDaysToDate(mon, i);
    return { key, label: name, full: shortDate(key) };
  });
  const points = statPointsFrom(sessions, buckets, 'day', mode);
  const unit = mode === 'time' ? '分钟' : '次';
  const rangeLabel = weekStatsOffset === 0 ? '本周' : (weekStatsOffset === -1 ? '上周' : `${-weekStatsOffset} 周前`);
  $('weekStatsTitle').textContent = mode === 'time' ? `${rangeLabel}运动时长` : `${rangeLabel}训练次数`;
  $('weekStatsChartTitle').textContent = `${shortDate(mon)} 起 7 天`;
  $('weekStatsTotal').textContent = `合计 ${points.reduce((sum, p) => sum + p.value, 0)} ${unit}`;
  $('weekStatsChart').innerHTML = buildStatBars(points, unit);
  const nextBtn = document.querySelector('[data-week-stats-nav="next"]');
  if (nextBtn) nextBtn.disabled = weekStatsOffset >= 0;
}

// v1.79（需求270）：◀ 上一周 / ▶ 下一周（最多回到本周）
async function shiftWeekStats(dir) {
  if (dir === 'prev') weekStatsOffset -= 1;
  else weekStatsOffset = Math.min(0, weekStatsOffset + 1);
  await renderWeekStatsDialog();
}

// 课程管理（含自定义动作加入课程 & 排序）
// v1.52（问题180）：按真实训练流程估算，每一段时间都要算进去：
// 每组前的起势准备（含休息后再次准备）、动作本身、组间休息、
// 左右侧每组中间的 20 秒切换休息；动作之间的额外休息在 estimatePlanMinutes 里累加。
function estimatePlanItemSeconds(item, exercise) {
  if (!exercise) return 0;
  // v1.58（问题200）：组数缺失时按「纯视频 1 组 / 普通动作 3 组」兜底。
  // 纯视频一组就是完整播一遍视频，旧逻辑统一 fallback 成 3 组会把一个 2 分钟视频算成 3 遍。
  const sets = clampInt(item.sets, 1, 20, exercise.pureVideo ? 1 : 3);
  const target = clampInt(item.target, 1, 999, 12);
  const rest = clampInt(item.restSeconds, 0, 600, 45);
  const prep = clampInt(exercise.prepSeconds, 0, 30, exercise.pureVideo ? 10 : 5);
  let workSeconds = 0;
  if (exercise.pureVideo && exercise.videoStats?.durationSeconds) {
    workSeconds = sets * clampInt(exercise.videoStats.durationSeconds, 1, 7200, 300);
  } else if (exercise.type === 'time') {
    // 左右侧计时动作两侧都要做（如两侧各拉伸 25 秒）
    workSeconds = sets * target * (isSplitSide(exercise) ? 2 : 1);
  } else {
    const phases = Array.isArray(exercise.tempoPhases) ? exercise.tempoPhases : [];
    const perRep = phases.length
      ? phases.reduce((sum, p) => sum + clampSeconds(p.seconds, 0.5, 120, 3), 0)
      : 3;
    const repsPerSet = target * (exercise.leftRight ? 2 : 1);
    workSeconds = sets * repsPerSet * perRep;
  }
  // 左右侧动作：左侧做完还有固定 20 秒切换休息（SIDE_SWITCH_SECONDS）
  const sideSwitchSeconds = isSplitSide(exercise) ? sets * 20 : 0;
  // 准备倒计时每组都会出现：首组 + 每次组间休息结束后的下一组
  return sets * prep + workSeconds + Math.max(0, sets - 1) * rest + sideSwitchSeconds;
}

function estimatePlanMinutes(items, exerciseMap) {
  const list = items || [];
  let seconds = 0;
  list.forEach((item, idx) => {
    seconds += estimatePlanItemSeconds(item, exerciseMap.get(item.exerciseId));
    const next = list[idx + 1];
    if (!next) return;
    const curEx = exerciseMap.get(item.exerciseId);
    const nextEx = exerciseMap.get(next.exerciseId);
    // 动作之间：非纯视频且当前动作设了休息时间时，切换前还会再休息一次
    if (curEx && nextEx && !curEx.pureVideo && !nextEx.pureVideo && clampInt(item.restSeconds, 0, 600, 45) > 0) {
      seconds += clampInt(item.restSeconds, 0, 600, 45);
    }
  });
  return seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0;
}

// 课程信息 HTML（查看课程 / 编辑中预览共用）
// v1.95（需求294）：查看课程时传入 trainedCount，在「预计计划用时」下一行显示「本课程已训练XX次」；
// 编辑中草稿预览不传该参数，保持原有展示。
function buildPlanDetailHtml(items, exerciseMap, trainedCount) {
  const minutes = estimatePlanMinutes(items, exerciseMap);
  const rows = items.length
    ? items.map((item, idx) => {
        const ex = exerciseMap.get(item.exerciseId);
        const name = ex ? ex.name : '已删除动作';
        const secs = estimatePlanItemSeconds(item, ex);
        // v2.03（需求312）：查看界面也显示本次重量，0 显示「自重」
        const detail = `${item.sets} 组 × ${item.target} ${ex?.type === 'time' ? '秒' : '次'} · ${itemWeightLabel(item)} · 组间休息 ${item.restSeconds} 秒 · 约 ${Math.max(1, Math.round(secs / 60))} 分钟`;
        return `<div class="plan-detail-row"><b>${idx + 1}. ${escapeHtml(name)}</b><small>${escapeHtml(detail)}</small></div>`;
      }).join('')
    : '<div class="empty-state">这个课程还没有添加动作。</div>';
  const trainedLine = typeof trainedCount === 'number'
    ? `<div class="detail-line"><b>本课程已训练：</b>${trainedCount} 次</div>`
    : '';
  return `
    <div class="detail-line"><b>预计计划用时：</b>约 ${minutes} 分钟（含每组起势准备、动作时间、组间休息、左右侧切换与动作间休息，按当前节拍估算）</div>
    ${trainedLine}
    <div class="detail-line"><b>课程组成（共 ${items.length} 项）</b></div>
    ${rows}
  `;
}

async function showPlanDetail(id) {
  const plan = (await getAll('plans')).find(p => p.id === id);
  if (!plan) return;
  // v1.58（问题199）：记录当前课程 id，动作时长变化后据此同步刷新详情预计用时
  const detailDlg = $('planDetailDialog');
  if (detailDlg) detailDlg.dataset.planId = id;
  const [exercises, trainedCount] = await Promise.all([
    getAll('exercises'),
    countPlanTrainingSessions(plan.id, plan.name)
  ]);
  const map = new Map(exercises.map(e => [e.id, e]));
  $('planDetailTitle').textContent = plan.name;
  $('planDetailContent').innerHTML = buildPlanDetailHtml(plan.items || [], map, trainedCount);
  // v1.46：课表与课程列表共用的查看弹窗，底部「完成 / 开始运动」各占一半
  const startBtn = $('planDetailStartBtn');
  if (startBtn) {
    startBtn.classList.toggle('hidden', !(plan.items || []).length);
    startBtn.onclick = () => {
      closeDialog('planDetailDialog');
      startPlan(plan.id);
    };
  }
  openDialog('planDetailDialog');
}

// 预览编辑中的课程：基于草稿动作与参数，不写入数据库
async function previewPlanDraft() {
  syncDraftItemsFromDom();
  const exercises = await getAll('exercises');
  const map = new Map(exercises.map(e => [e.id, e]));
  const items = draftPlanItems.filter(i => map.has(i.exerciseId));
  $('planPreviewTitle').textContent = '预览：' + ($('planName').value.trim() || '未命名课程');
  $('planPreviewContent').innerHTML = buildPlanDetailHtml(items, map);
  openDialog('planPreviewDialog');
}

// v1.45：课程排序——置顶优先，其余按自定义顺序（order）；无 order 的旧课程按更新时间
function sortPlansForDisplay(plans) {
  return [...plans].sort((a, b) => {
    const pa = a.pinned ? 1 : 0, pb = b.pinned ? 1 : 0;
    if (pa !== pb) return pb - pa;
    if (typeof a.order === 'number' && typeof b.order === 'number') return a.order - b.order;
    if (typeof a.order === 'number') return -1;
    if (typeof b.order === 'number') return 1;
    return new Date(b.updatedAt) - new Date(a.updatedAt);
  });
}

// v1.45：保存课程的自定义顺序（置顶标记 + 序号）
async function persistPlanOrder(orderedPlans) {
  for (let i = 0; i < orderedPlans.length; i++) {
    orderedPlans[i].order = i;
    await put('plans', orderedPlans[i]);
  }
}

async function renderPlans() {
  let plans = sortPlansForDisplay(await getAll('plans'));
  const exercises = await getAll('exercises');
  const map = new Map(exercises.map(e => [e.id, e]));
  // v1.67（问题233）：课程检索只匹配课程标题，不再匹配课程里的动作名
  const q = ($('planSearch')?.value || '').trim().toLowerCase();
  if (q) plans = plans.filter(p => (p.name || '').toLowerCase().includes(q));
  $('planList').innerHTML = plans.length
    ? plans.map((p, idx) => {
        const minutes = estimatePlanMinutes(p.items || [], map);
        const namesHtml = (p.items || []).map(i => `<span class="plan-action-chip">${escapeHtml(map.get(i.exerciseId)?.name || '已删除动作')}</span>`).join('');
        const pinLabel = p.pinned ? '取消置顶' : '置顶';
        return `<article class="item-card">
          <div class="item-top">
            <div><h3>${p.pinned ? '📌 ' : ''}${escapeHtml(p.name)}</h3><p>预计用时：约 ${minutes} 分钟</p><div class="plan-action-names">${namesHtml || '<span class="plan-action-chip">暂无动作</span>'}</div></div>
            <span class="tag">${(p.items || []).length}个动作</span>
          </div>
          <div class="card-actions">
            <button class="small-btn blue" data-start-plan="${escapeHtml(p.id)}">开始训练</button>
            <button class="small-btn" data-view-plan="${escapeHtml(p.id)}">查看课程</button>
            <button class="small-btn" data-edit-plan="${escapeHtml(p.id)}">编辑</button>
            <button class="small-btn" data-delete-plan="${escapeHtml(p.id)}">删除</button>
          </div>
          <div class="card-actions sort-actions">
            <button class="mini-op-btn" data-plan-up="${escapeHtml(p.id)}" ${idx === 0 ? 'disabled' : ''} title="上移">↑ 上移</button>
            <button class="mini-op-btn" data-plan-down="${escapeHtml(p.id)}" ${idx === plans.length - 1 ? 'disabled' : ''} title="下移">↓ 下移</button>
            <button class="mini-op-btn" data-plan-pin="${escapeHtml(p.id)}" title="${pinLabel}">${pinLabel}</button>
          </div>
        </article>`;
      }).join('')
    : (q ? '<div class="list-card empty-state">没有找到匹配的课程，换个关键词试试。</div>'
         : '<div class="list-card empty-state">还没有训练课程。点击右上角新建第一套课程。</div>');
}

/* ===== 本周课表渲染与编辑（v1.37 转置视图） ===== */
async function renderWeeklyTable() {
  const wrap = $('weeklyTableWrap');
  if (!wrap) return;
  const weekStart = await ensureWeeklyViewWeek();
  const schedule = await getWeeklySchedule();
  const cellMap = schedule.weeks[weekStart]?.cells || {};
  const plans = await getAll('plans');
  const planMap = new Map(plans.map(p => [p.id, p]));
  const exercises = await getAll('exercises');
  const exerciseMap = new Map(exercises.map(e => [e.id, e]));
  const sessions = await getAll('sessions');
  const datesForWeek = weekDates(weekStart);
  const dateByDay = Object.fromEntries(datesForWeek.map(d => [d.day, d.date]));

  const allWeeks = [...new Set([...Object.keys(schedule.weeks), schedule.currentWeekStart, weekStart])].sort().reverse();
  const select = $('weeklyWeekSelect');
  if (select) {
    select.innerHTML = allWeeks.map(ws =>
      `<option value="${ws}" ${ws === weekStart ? 'selected' : ''}>${weekLabel(ws, schedule.currentWeekStart)} · ${ws}</option>`).join('');
  }

  const dates = weekDates(weekStart);
  // v1.39：表头只显示周一~周日，不再显示 2026-11-30 这类具体日期
  const head = `<thead><tr><th class="weekly-row-head">时间 / 部位</th>${
    dates.map(d => `<th class="weekly-date-head"><span>${d.day}</span></th>`).join('')
  }</tr></thead>`;

  const slotRow = slot => {
    const tds = dates.map(d => {
      const cell = cellMap[weeklyCellKey(d.day, slot.key)];
      const text = cell?.text ? `<span class="weekly-cell-text">${escapeHtml(cell.text)}</span>` : '';
      // v1.52（问题181）：同一时段可显示多个课程链接
      // v1.62（问题212-2）：每门课程单独判定、在课程名前各自打勾，不再整格一个勾
      const planIds = weeklyCellPlanIds(cell);
      const planHtml = planIds.map(pid => {
        const plan = planMap.get(pid);
        const mark = weeklyMarkHtml(weeklyPlanDoneState(pid, dateByDay[d.day], sessions));
        const link = plan
          ? `<button type="button" class="weekly-plan-link" data-weekly-view-plan="${escapeHtml(plan.id)}">${escapeHtml(plan.name)} ›</button>`
          : '<span class="weekly-cell-text muted">课程已删除</span>';
        return `<span class="weekly-plan-entry">${mark}${link}</span>`;
      }).join('');
      const attr = `${d.day}|${slot.key}`;
      // v1.62：只有纯文字格（没有关联课程）才保留整格勾，避免一个勾管一个时段
      // v1.69（问题236）：临时反写课程不算「关联课程」——纯文字格被反写课程占据后，
      // 整格勾必须保留，否则当天跑步打卡（无 planId）会既没有整格勾、也没有课程勾。
      const hasFixedPlan = weeklyCellFixedPlanIds(cell).length > 0;
      // v1.79（需求268）：清空周课表后 cell 为 undefined，必须可选链，否则渲染抛错中断、旧表格不刷新
      const showCellMark = cell?.text && cell.text.trim() ? !hasFixedPlan : !planIds.length;
      const state = showCellMark ? weeklyCellDoneState(cell, dateByDay[d.day], slot.key, sessions) : null;
      const mark = weeklyMarkHtml(state);
      // v1.52（问题181）：每个时段格都常驻一个「＋」，点它可直接加/编辑课程；空格保留「＋ 添加」提示
      // v1.79（需求267）：去掉重复的 ✎ 编辑图标，只保留「＋」——两者功能相同，统一走 ＋
      const hasContent = Boolean(text || planHtml);
      const plusBtn = `<button type="button" class="weekly-add-cell" data-weekly-cell="${escapeHtml(attr)}" title="添加/编辑课程">＋</button>`;
      const inner = hasContent
        ? `${text}${planHtml}${plusBtn}`
        : `<button type="button" class="weekly-empty-cell" data-weekly-cell="${escapeHtml(attr)}">＋ 添加</button>`;
      return `<td class="weekly-cell">${mark}${inner}</td>`;
    }).join('');
    return `<tr><th class="weekly-row-head">${slot.label}</th>${tds}</tr>`;
  };

  const muscleRow = `<tr><th class="weekly-row-head">部位</th>${dates.map(d => {
    const muscles = weeklyDayMuscles(d.day, cellMap, planMap, exerciseMap);
    const html = muscles.length
      ? muscles.map(m => `<span class="weekly-muscle-tag">${escapeHtml(m)}</span>`).join('')
      : '<span class="muted">—</span>';
    return `<td class="weekly-muscles">${html}</td>`;
  }).join('')}</tr>`;

  // v1.39：label 移到工具栏上方独立容器，横屏按钮在其右侧；label 不再显示具体日期
  const label = $('weeklyWeekLabel');
  if (label) label.innerHTML = `当前查看：<b>${weekLabel(weekStart, schedule.currentWeekStart)}</b>`;
  // v1.55（问题191）：勾选状态跟随当前查看周，切换周次后自动取消
  const useLast = $('weeklyUseLastWeek');
  if (useLast) useLast.checked = weeklyCopiedFromWeek === weekStart;
  wrap.innerHTML = `<table class="weekly-table weekly-table-transpose">${head}<tbody>${WEEK_SLOTS.map(slotRow).join('')}${muscleRow}</tbody></table>`;
  preloadWeeklyShare(); // 课表渲染后后台预生成，点导出时零 await
}

// 横屏查看（v1.44）：安卓继续用全屏 + 方向锁；iOS 不允许网页主动旋转屏幕，
// 改为点击后立即切换成横屏专用布局并提示用户手动旋转，避免「点了没反应」。
let weeklyLandscapeOn = false;
function isIOSDevice() {
  const ua = navigator.userAgent || '';
  return /iP(hone|od|ad)/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// ===== v1.70（问题240）：安卓画中画浮窗（节拍/计数画面）+ 语音报数 =====
// 纯网页无法做系统悬浮窗，用 <video> 的原生画中画承载 canvas 画面：退出 App/切微信后小窗仍在，
// 报数沿用 speak() 语音队列。iOS Safari 不支持网页画中画，按钮隐藏并给出提示。
let pipCanvas = null, pipVideo = null, pipStream = null, pipTimer = null;
// v1.87（需求285）：当前节拍阶段对应的圆圈颜色（仅运动进行中、且有节拍时有效）。
// 训练页中央圆圈与画中画浮窗共用同一个取色入口，保证颜色同步；无节拍/非运动阶段返回 null。
function currentPhaseCircleColor() {
  const ex = runner ? currentRunnerItem()?.exercise : null;
  const phases = ex && Array.isArray(ex.tempoPhases) ? ex.tempoPhases : [];
  if (!runner || runner.phase !== 'work' || !phases.length) return null;
  const phase = phases[runner.tempoIndex] || phases[0];
  const c = phase && phase.color;
  return /^#[0-9a-f]{6}$/i.test(c || '') ? c : PHASE_COLOR.other;
}
function pipSupported() {
  return !isIOSDevice()
    && typeof document !== 'undefined'
    && document.pictureInPictureEnabled === true
    && typeof HTMLVideoElement !== 'undefined'
    && typeof HTMLVideoElement.prototype.requestPictureInPicture === 'function';
}
function pipPhaseText() {
  if (!runner) return { kicker: '未训练', name: 'FitLog', num: '—', sub: '' };
  const item = currentRunnerItem();
  const ex = item ? item.exercise : null;
  // v2.01（需求305/306）：休息阶段侧别同样按「接下来要做的那一侧」显示
  const sideTag = runner.phase === 'rest'
    ? (runnerRestSideLabel() ? ` · ${runnerRestSideLabel()}` : '')
    : (isSplitSide(ex) ? (runner.sideStage === 'right' ? ' · 右侧' : ' · 左侧') : '');
  const kicker = `${runner.index + 1}/${runner.items.length} · 第${runner.setIndex}/${item ? item.sets : '?'}组${sideTag}`;
  const name = ex ? ex.name : '';
  let num = '', sub = '';
  if (runner.phase === 'work') {
    if (Array.isArray(ex?.tempoPhases) && ex.tempoPhases.length) {
      const p = ex.tempoPhases[runner.tempoIndex] || ex.tempoPhases[0];
      num = p?.label || '动';
      sub = `${runner.completedRepsInSet} 次`;
    } else if (ex?.type === 'time') {
      num = String(getTimedRemaining());
      sub = '秒';
    } else {
      num = String(runner.completedRepsInSet || 0);
      sub = '次';
    }
  } else if (runner.phase === 'rest') {
    num = String(runner.remaining);
    sub = runner.restKind === 'switch' ? '切换休息' : '休息';
  } else if (runner.phase === 'prepare') {
    num = String(runner.prepareQuickStart ? Math.min(3, runner.remaining) : runner.remaining);
    sub = '起势准备';
  } else if (runner.phase === 'done') {
    num = '✓';
    sub = '已完成';
  }
  return { kicker, name, num, sub };
}
function drawPipFrame() {
  if (!pipCanvas) return;
  const ctx = pipCanvas.getContext('2d');
  const W = pipCanvas.width, H = pipCanvas.height;
  const d = pipPhaseText();
  // v1.87（需求285）：运动进行中（有节拍圆圈）时浮窗背景同步圆圈当前阶段色；
  // 未训练 / 准备 / 休息 / 完成 / 无节拍动作仍用原来的墨绿色，避免误导。
  const bgColor = currentPhaseCircleColor() || '#0f766e';
  ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(d.kicker, W / 2, 34);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 30px sans-serif';
  ctx.fillText(d.name.length > 10 ? d.name.slice(0, 10) + '…' : d.name, W / 2, 74);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 86px sans-serif';
  ctx.fillText(String(d.num), W / 2, 168);
  ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = 'bold 22px sans-serif';
  ctx.fillText(d.sub, W / 2, 200);
}
async function openTrainingPip() {
  if (!runner) { showToast('请先开始训练'); return; }
  if (!pipSupported()) { showToast('此设备不支持网页画中画，语音报数仍正常'); return; }
  try {
    if (pipVideo && document.pictureInPictureElement === pipVideo) {
      await document.exitPictureInPicture();
      return;
    }
    if (!pipCanvas) {
      pipCanvas = document.createElement('canvas');
      pipCanvas.width = 360; pipCanvas.height = 220;
    }
    drawPipFrame();
    pipStream = pipCanvas.captureStream(10);
    pipVideo = document.createElement('video');
    pipVideo.srcObject = pipStream;
    pipVideo.muted = true;
    pipVideo.playsInline = true;
    await pipVideo.play();
    await pipVideo.requestPictureInPicture();
    clearInterval(pipTimer);
    pipTimer = setInterval(drawPipFrame, 300);
    pipVideo.addEventListener('leavepictureinpicture', closeTrainingPip, { once: true });
    showToast('画中画已开启，切到微信也能看画面并听报数');
  } catch (e) {
    closeTrainingPip();
    showToast('画中画开启失败，语音报数仍正常');
  }
}
function closeTrainingPip() {
  if (pipTimer) { clearInterval(pipTimer); pipTimer = null; }
  if (pipStream) { pipStream.getTracks().forEach(t => t.stop()); pipStream = null; }
  if (pipVideo) {
    try { if (document.pictureInPictureElement === pipVideo) document.exitPictureInPicture(); } catch (_) {}
    try { pipVideo.pause(); } catch (_) {}
    pipVideo.srcObject = null;
    pipVideo = null;
  }
  pipCanvas = null;
}
function setWeeklyLandscapeClass(on) {
  document.documentElement.classList.toggle('weekly-landscape-mode', !!on);
}
async function toggleWeeklyLandscape() {
  if (weeklyLandscapeOn) { await exitWeeklyLandscape(); return; }
  const el = $('weeklyFullscreenArea') || $('weeklyTableWrap');
  if (!el) { showToast('课表尚未加载'); return; }

  const ios = isIOSDevice();
  if (!ios) {
    try {
      if (el.requestFullscreen) await el.requestFullscreen();
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      try { if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch (_) {}
    } catch (_) { /* 全屏失败也继续用布局压缩方案，保证按钮有反馈 */ }
  }

  weeklyLandscapeOn = true;
  setWeeklyLandscapeClass(true);
  const btn = $('weeklyLandscapeBtn');
  if (btn) btn.textContent = '退出横屏';
  showToast(ios
    ? (window.innerWidth > window.innerHeight ? '已切换横屏布局' : '已切换横屏布局，请把手机横过来')
    : '已进入横屏查看；再点一次或按 Esc 退出');
}

async function exitWeeklyLandscape() {
  weeklyLandscapeOn = false;
  setWeeklyLandscapeClass(false);
  const btn = $('weeklyLandscapeBtn');
  if (btn) btn.textContent = '横屏查看';
  try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (_) {}
  try { if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen(); } catch (_) {}
}

// 用户按 Esc 退出全屏时同步按钮状态（iOS 不触发 fullscreenchange，需排除）
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && weeklyLandscapeOn && !isIOSDevice()) {
    weeklyLandscapeOn = false;
    setWeeklyLandscapeClass(false);
    const btn = $('weeklyLandscapeBtn');
    if (btn) btn.textContent = '横屏查看';
  }
});

// ===== v1.96（需求295）：全屏课表「保存图片」——原生 Canvas 2D 导出 PNG =====
// 离线可用、不引外部库。按「当前查看周」重绘：周次标题 + 周一~周日 × 上午/下午/晚上，
// 包含格子文字、关联课程名与每门课程 / 整格的 ✓✕ 打勾状态；按用户要求不含底部部位行。
function canvasTrimEllipsis(ctx, text, maxWidth) {
  let out = String(text || '');
  while (out.length > 1 && ctx.measureText(out + '…').width > maxWidth) out = out.slice(0, -1);
  return out + '…';
}
function canvasWrapText(ctx, text, maxWidth, maxLines) {
  const chars = Array.from(String(text || ''));
  const lines = [];
  let line = '';
  for (let i = 0; i < chars.length; i++) {
    const next = line + chars[i];
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = chars[i];
      if (lines.length === maxLines) {
        lines[maxLines - 1] = canvasTrimEllipsis(ctx, lines[maxLines - 1], maxWidth);
        return lines;
      }
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
function drawWeeklyPngMark(ctx, x, y, state, size) {
  if (state !== 'done' && state !== 'missed') return;
  // v1.97（需求295修正）：隔离画布状态，避免 textAlign/textBaseline 污染后续课程名绘制导致歪斜
  ctx.save();
  const r = size / 2;
  ctx.beginPath();
  ctx.arc(x + r, y + r, r, 0, Math.PI * 2);
  ctx.fillStyle = state === 'done' ? '#dcfce7' : '#fee2e2';
  ctx.fill();
  ctx.fillStyle = state === 'done' ? '#15803d' : '#b91c1c';
  ctx.font = `800 ${Math.round(size * 0.72)}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(state === 'done' ? '✓' : '✕', x + r, y + r + 0.5);
  ctx.restore();
}
async function collectWeeklyPngCells(weekStart) {
  const schedule = await getWeeklySchedule();
  const cellMap = schedule.weeks[weekStart]?.cells || {};
  const plans = await getAll('plans');
  const planMap = new Map(plans.map(p => [p.id, p]));
  const sessions = await getAll('sessions');
  const dates = weekDates(weekStart);
  const dateByDay = Object.fromEntries(dates.map(d => [d.day, d.date]));
  const rows = WEEK_SLOTS.map(slot => ({
    slot,
    cells: dates.map(d => {
      const cell = cellMap[weeklyCellKey(d.day, slot.key)];
      const text = String(cell?.text || '').trim();
      const planIds = weeklyCellPlanIds(cell);
      const planEntries = planIds.map(pid => ({
        name: planMap.get(pid)?.name || '课程已删除',
        mark: weeklyPlanDoneState(pid, dateByDay[d.day], sessions)
      }));
      const hasFixedPlan = weeklyCellFixedPlanIds(cell).length > 0;
      const showCellMark = text ? !hasFixedPlan : !planIds.length;
      return {
        text,
        plans: planEntries,
        cellMark: showCellMark ? weeklyCellDoneState(cell, dateByDay[d.day], slot.key, sessions) : null
      };
    })
  }));
  return { weekStart, label: weekLabel(weekStart, schedule.currentWeekStart), dates, rows };
}
function buildWeeklyPngCanvas(data) {
  const FONT = '"PingFang SC","Microsoft YaHei",system-ui,sans-serif';
  // v1.97（用户补充）：适当收窄列宽，让保存的 PNG 更适合手机竖屏查看
  const PAD = 18, TITLE_H = 66, HEAD_H = 40, ROW_HEAD_W = 76, DAY_W = 148;
  const W = PAD * 2 + ROW_HEAD_W + DAY_W * 7;
  const TEXT_MAX = DAY_W - 20;
  const measure = document.createElement('canvas').getContext('2d');
  // 统一排版口径后再计算行高，保证任何文字都不会被裁切
  const laid = data.rows.map(row => {
    const cells = row.cells.map(c => {
      measure.font = `14px ${FONT}`;
      const textLines = c.text ? canvasWrapText(measure, c.text, TEXT_MAX, 3) : [];
      const planLines = c.plans.map(p => {
        measure.font = `13px ${FONT}`;
        const lines = canvasWrapText(measure, p.name, TEXT_MAX - 26, 2);
        const width = Math.min(TEXT_MAX - 24, Math.max(...lines.map(l => measure.measureText(l).width)) + 10);
        return { mark: p.mark, lines, width };
      });
      let h = 10;
      if (c.cellMark) h += 26;
      h += textLines.length * 20 + (textLines.length ? 4 : 0);
      h += planLines.reduce((acc, p) => acc + 6 + Math.max(22, p.lines.length * 17), 0);
      return { ...c, textLines, planLines, height: Math.max(86, h + 10) };
    });
    return { slot: row.slot, cells, height: Math.max(96, ...cells.map(c => c.height)) };
  });
  const H = PAD * 2 + TITLE_H + HEAD_H + laid.reduce((acc, r) => acc + r.height, 0);
  const dpr = Math.min(3, Math.max(2, window.devicePixelRatio || 2));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  // 顶部标题栏
  ctx.fillStyle = '#142b45'; ctx.fillRect(PAD, PAD, W - PAD * 2, TITLE_H);
  ctx.fillStyle = '#ffffff'; ctx.font = `700 22px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('FitLog 课表', PAD + 18, PAD + TITLE_H / 2);
  ctx.font = `400 14px ${FONT}`; ctx.textAlign = 'right';
  ctx.fillText(data.label, PAD + W - PAD * 2 - 18, PAD + TITLE_H / 2);
  let y = PAD + TITLE_H;
  // 表头
  ctx.fillStyle = '#eef4fb'; ctx.fillRect(PAD, y, W - PAD * 2, HEAD_H);
  ctx.strokeStyle = '#e7ebf0'; ctx.lineWidth = 1;
  ctx.strokeRect(PAD + 0.5, y + 0.5, W - PAD * 2 - 1, HEAD_H - 1);
  ctx.fillStyle = '#2b4a6b'; ctx.font = `700 14px ${FONT}`; ctx.textAlign = 'center';
  ctx.fillText('时间 / 部位', PAD + ROW_HEAD_W / 2, y + HEAD_H / 2);
  data.dates.forEach((d, i) => {
    const x = PAD + ROW_HEAD_W + i * DAY_W;
    ctx.strokeRect(x + 0.5, y + 0.5, DAY_W - 1, HEAD_H - 1);
    ctx.fillText(d.day, x + DAY_W / 2, y + HEAD_H / 2);
  });
  y += HEAD_H;
  // 时段行（按用户要求不画底部部位行）
  laid.forEach(row => {
    const h = row.height;
    ctx.fillStyle = '#eef4fb'; ctx.fillRect(PAD, y, ROW_HEAD_W, h);
    ctx.strokeRect(PAD + 0.5, y + 0.5, ROW_HEAD_W - 1, h - 1);
    ctx.fillStyle = '#2b4a6b'; ctx.font = `700 14px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(row.slot.label, PAD + ROW_HEAD_W / 2, y + h / 2);
    row.cells.forEach((c, i) => {
      const x = PAD + ROW_HEAD_W + i * DAY_W;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, DAY_W, h);
      ctx.strokeStyle = '#e7ebf0'; ctx.strokeRect(x + 0.5, y + 0.5, DAY_W - 1, h - 1);
      const cx = x + 10;
      let cy = y + 10;
      if (c.cellMark) { drawWeeklyPngMark(ctx, cx, cy, c.cellMark, 20); cy += 26; }
      ctx.fillStyle = '#182536'; ctx.font = `14px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      c.textLines.forEach(line => { ctx.fillText(line, cx, cy); cy += 20; });
      if (c.textLines.length) cy += 4;
      c.planLines.forEach(p => {
        const top = cy;
        drawWeeklyPngMark(ctx, cx, top, p.mark, 18);
        const tx = cx + 24;
        const boxH = Math.max(20, p.lines.length * 17);
        ctx.font = `13px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#e3f0ff';
        ctx.fillRect(tx - 4, top - 2, Math.max(24, p.width), boxH + 4);
        ctx.fillStyle = '#1257a0';
        p.lines.forEach((line, idx) => ctx.fillText(line, tx, top + 2 + idx * 17));
        cy += 6 + Math.max(22, boxH);
      });
    });
    y += h;
  });
  return canvas;
}
// v1.100（需求304）：文件名按「保存当天日期 + 时分」，同一分钟内再次保存自动追加 _2/_3，
// 避免 Android 下载管理器因同名文件拒绝后续保存；序号存 sessionStorage，刷新页面也不撞名。
// v2.05（需求317）：时间精确到秒（HHmmss），同一分钟想保存不同周的课表也不会重名；同一秒内再次保存仍自动追加 _2/_3。
function nextWeeklyPngFilename(now = new Date()) {
  const stamp = `${isoDateLocal(now)}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
  try {
    const prev = JSON.parse(sessionStorage.getItem('fitlogWeeklyPngSeq') || 'null');
    const seq = prev && prev.stamp === stamp ? (Number(prev.n) || 0) + 1 : 1;
    sessionStorage.setItem('fitlogWeeklyPngSeq', JSON.stringify({ stamp, n: seq }));
    return seq === 1 ? `FitLog课表_${stamp}.png` : `FitLog课表_${stamp}_${seq}.png`;
  } catch (_) {
    return `FitLog课表_${stamp}_${Date.now() % 100000}.png`;
  }
}
// v2.03（需求310）：连续自动下载会被 Android 浏览器/PWA 拦截（只放出第一张），
// 改为生成后先在应用内弹窗预览，用户长按图片保存到相册。
// v2.06（需求316 修正）：形似「直接下载」的按钮在本机存不下来且系统命名丢失（下载.png），已取消，
// 弹窗只保留「长按图片保存」与「分享图片」。
// v2.07（需求316 续）：预览图的 src 不再用 data: 地址（没有文件名，系统长按下载只会存成「下载.png」），
// 改由 Service Worker 提供带文件名的同源网址 `./__dl__/<文件名>`；SW 未就绪时退回 data: 地址保证预览可用。
function weeklyPngNamedUrl(filename) {
  try { return new URL(`./__dl__/${encodeURIComponent(filename)}`, location.href).href; } catch (_) { return ''; }
}
function publishWeeklyPngToSw(url, filename, blob) {
  return new Promise(resolve => {
    const sw = navigator.serviceWorker;
    if (!url || !sw || !sw.controller || typeof MessageChannel !== 'function') { resolve(false); return; }
    let settled = false;
    const finish = ok => { if (settled) return; settled = true; clearTimeout(timer); resolve(Boolean(ok)); };
    const timer = setTimeout(() => finish(false), 900);
    try {
      const channel = new MessageChannel();
      channel.port1.onmessage = ev => finish(ev.data && ev.data.ok);
      sw.controller.postMessage({ type: 'weekly-png', url, filename, blob }, [channel.port2]);
    } catch (_) { finish(false); }
  });
}
let weeklyPngPreviewState = null;
async function saveWeeklyPng() {
  try {
    const weekStart = await ensureWeeklyViewWeek();
    const data = await collectWeeklyPngCells(weekStart);
    const canvas = buildWeeklyPngCanvas(data);
    const blob = await new Promise(resolve => {
      if (canvas.toBlob) canvas.toBlob(resolve, 'image/png');
      else {
        try {
          const parts = canvas.toDataURL('image/png').split(',');
          const bin = atob(parts[1]);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          resolve(new Blob([arr], { type: 'image/png' }));
        } catch (_) { resolve(null); }
      }
    });
    if (!blob) { showToast('课表图片生成失败，请重试'); return; }
    // v2.05（需求317）：按保存当天日期+时分秒命名，同一秒多次保存自动加序号
    // v2.06：预览状态只保留 blob（供分享图片）与文件名，不再生成下载链接
    // v2.07：优先用 Service Worker 的带文件名网址（长按下载能拿到 FitLog课表_日期_时分秒.png），失败退回 data: 地址
    const filename = nextWeeklyPngFilename();
    const namedUrl = weeklyPngNamedUrl(filename);
    const swReady = await publishWeeklyPngToSw(namedUrl, filename, blob);
    const imgSrc = swReady ? namedUrl : canvas.toDataURL('image/png');
    weeklyPngPreviewState = { blob, filename, src: imgSrc };
    const img = $('weeklyPngPreviewImg');
    if (img) img.src = imgSrc;
    const hint = $('weeklyPngHint');
    if (hint) hint.textContent = '长按下方图片，在弹出菜单中选择「下载图片」即可保存；也可点「分享图片」发送到其他应用。';
    openDialog('weeklyPngDialog');
  } catch (e) {
    showToast('保存图片失败：' + (e?.message || '请重试'));
  }
}

// v2.05（需求316）：点「分享图片」时调起系统分享（图片文件）；v2.06 按钮改名并去掉「保存」字样。
// 必须在点击事件的同步调用栈里触发，中间不能有 await。
function shareWeeklyPngFile() {
  const cur = weeklyPngPreviewState;
  if (!cur || !cur.blob) return false;
  let file = null;
  try {
    file = typeof File === 'function' ? new File([cur.blob], cur.filename, { type: 'image/png' }) : null;
  } catch (_) { file = null; }
  let canFiles = false;
  if (file && navigator.share && typeof navigator.canShare === 'function') {
    try { canFiles = navigator.canShare({ files: [file] }); } catch (_) { canFiles = false; }
  }
  if (!canFiles) return false;
  try {
    const p = navigator.share({ files: [file], title: 'FitLog 课表' });
    p.then(() => showToast('已调起系统分享，请选择要分享到的应用'))
      .catch(err => {
        if (err && err.name === 'AbortError') { showToast('已取消分享'); return; }
        showToast('系统分享未成功' + (err && err.name ? '（' + err.name + '）' : '') + '，请长按图片保存到相册');
      });
  } catch (_) {
    return false;
  }
  return true;
}

let weeklyEditingCell = null;
let weeklyEditingPlanIds = [];
let weeklyEditingPlanNames = new Map();

// v1.52（问题181）：格子里的课程清单（可增删），只改编辑器内存状态，保存时才写回 IndexedDB
function renderWeeklyCellPlanList() {
  const box = $('weeklyCellPlanList');
  if (!box) return;
  box.innerHTML = weeklyEditingPlanIds.length
    ? weeklyEditingPlanIds.map((id, idx) => {
        const name = weeklyEditingPlanNames.get(id) || '课程已删除';
        return `<div class="weekly-plan-item"><span>${escapeHtml(name)}</span><button type="button" class="small-btn danger-text" data-weekly-remove-plan="${idx}">移除</button></div>`;
      }).join('')
    : '<p class="muted">还没有添加课程（选好课程后点「＋ 添加」）</p>';
  box.querySelectorAll('[data-weekly-remove-plan]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.weeklyRemovePlan);
      if (Number.isInteger(idx)) weeklyEditingPlanIds.splice(idx, 1);
      renderWeeklyCellPlanList();
    };
  });
}

async function openWeeklyCellEditor(day, slot) {
  weeklyEditingCell = { day, slot };
  const weekStart = await ensureWeeklyViewWeek();
  const schedule = await getWeeklySchedule();
  const cell = schedule.weeks[weekStart]?.cells[weeklyCellKey(day, slot)] || {};
  const slotLabel = WEEK_SLOTS.find(s => s.key === slot)?.label || slot;
  $('weeklyCellTitle').textContent = `${weekLabel(weekStart, schedule.currentWeekStart)} · ${day} · ${slotLabel}`;
  $('weeklyCellText').value = cell.text || '';
  const select = $('weeklyCellPlan');
  const plans = (await getAll('plans')).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  select.innerHTML = '<option value="">选择课程</option>' + plans.map(p =>
    `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('');
  select.value = '';
  weeklyEditingPlanNames = new Map(plans.map(p => [p.id, p.name]));
  weeklyEditingPlanIds = weeklyCellPlanIds(cell);
  renderWeeklyCellPlanList();
  openDialog('weeklyCellDialog');
}

async function saveWeeklyCell() {
  if (!weeklyEditingCell) return;
  const weekStart = await ensureWeeklyViewWeek();
  const schedule = await getWeeklySchedule();
  const cells = { ...(schedule.weeks[weekStart]?.cells || {}) };
  const text = ($('weeklyCellText').value || '').trim();
  // v1.52（问题181）：保存同一时段的多个课程；planId 保留第一个以兼容旧逻辑与 CSV
  const planIds = [...weeklyEditingPlanIds];
  const key = weeklyCellKey(weeklyEditingCell.day, weeklyEditingCell.slot);
  if (text || planIds.length) {
    // v1.62（问题212-1）：手动编辑同一格时保留原有「临时反写」标记，避免把临时课程变成固定课表
    const autoIds = weeklyCellAutoPlanIds(cells[key]).filter(id => planIds.includes(id));
    const cell = { text, planId: planIds[0] || '', planIds };
    if (autoIds.length) cell.autoPlanIds = autoIds;
    cells[key] = cell;
  } else delete cells[key];
  await saveWeekCells(weekStart, cells);
  closeDialog('weeklyCellDialog');
  weeklyEditingCell = null;
  await renderWeeklyTable();
  showToast('课表已保存');
}

async function clearWeeklyCell() {
  if (!weeklyEditingCell) return;
  const weekStart = await ensureWeeklyViewWeek();
  const schedule = await getWeeklySchedule();
  const cells = { ...(schedule.weeks[weekStart]?.cells || {}) };
  delete cells[weeklyCellKey(weeklyEditingCell.day, weeklyEditingCell.slot)];
  await saveWeekCells(weekStart, cells);
  closeDialog('weeklyCellDialog');
  weeklyEditingCell = null;
  await renderWeeklyTable();
  showToast('本格已清除');
}

async function openPlanEditor(plan = null) {
  await populateCategorySelects();
  $('planDialogTitle').textContent = plan ? '编辑课程' : '新建课程';
  $('planId').value = plan?.id || '';
  $('planName').value = plan?.name || '';
  $('planExerciseSearch').value = '';
  $('quickCustomPanel').classList.add('hidden');
  $('quickCustomArrow').textContent = '▾';
  $('qcName').value = '';
  $('qcCue').value = '';

  draftPlanItems = (plan?.items || []).map(i => ({
    exerciseId: i.exerciseId,
    sets: clampInt(i.sets, 1, 20, 3),
    target: clampInt(i.target, 1, 999, 12),
    restSeconds: clampInt(i.restSeconds, 0, 600, 45),
    weight: normalizeWeight(i.weight) // v2.03（需求311）：旧课程无重量字段按 0（自重）
  }));

  await renderPlanEditorLists();
  openDialog('planDialog');
}

async function renderPlanEditorLists() {
  syncSearchClearState('planExerciseSearch');
  const exercises = sortExercisesForDisplay(await getAll('exercises'));
  const byId = new Map(exercises.map(e => [e.id, e]));
  const query = $('planExerciseSearch').value.trim().toLowerCase();

  // 1. 已选动作列表（支持上移/下移/移除/改组数与目标）
  const selContainer = $('selectedPlanItems');
  if (!draftPlanItems.length) {
    selContainer.innerHTML = '<div class="empty-state" style="padding:10px">尚未添加动作，请在下方勾选或使用上方“自定义动作加入课程”。</div>';
  } else {
    selContainer.innerHTML = draftPlanItems.map((item, idx) => {
      const ex = byId.get(item.exerciseId);
      const title = ex ? `${ex.name}（${ex.muscle}）` : '已删除动作';
      return `
        <div class="selected-plan-card" data-sel-idx="${idx}">
          <div class="selected-plan-head">
            <b>${idx + 1}. ${escapeHtml(title)}</b>
            <div class="selected-plan-ops">
              <button type="button" class="mini-op-btn" data-pin-first="${idx}" ${idx === 0 ? 'disabled' : ''} title="置顶到第一个">⇤</button>
              <button type="button" class="mini-op-btn" data-move-up="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="mini-op-btn" data-move-down="${idx}" ${idx === draftPlanItems.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="mini-op-btn" data-add-again="${idx}" title="在课程中再安排一次该动作">+1次</button>
              <button type="button" class="mini-op-btn" data-remove-sel="${idx}">移除</button>
            </div>
          </div>
          <div class="selected-plan-inputs">
            <label>组数<span class="stepper sel-stepper"><button type="button" data-step-btn="-1" title="减少一组">−</button><input type="number" min="1" max="20" class="sel-sets" value="${item.sets}"><button type="button" data-step-btn="1" title="增加一组">＋</button></span></label>
            <label>次数/秒<span class="stepper sel-stepper"><button type="button" data-step-btn="-1" title="减少">−</button><input type="number" min="1" max="999" class="sel-target" value="${item.target}"><button type="button" data-step-btn="1" title="增加">＋</button></span></label>
            <label>休息(秒)<span class="stepper sel-stepper"><button type="button" data-step-btn="-5" title="减少5秒">−</button><input type="number" min="0" max="600" class="sel-rest" value="${item.restSeconds}"><button type="button" data-step-btn="5" title="增加5秒">＋</button></span></label>
            <label>重量(kg)<span class="stepper sel-stepper"><button type="button" data-step-btn="-0.5" title="减少0.5kg">−</button><input type="number" min="0" max="999" step="0.5" class="sel-weight" value="${normalizeWeight(item.weight)}" inputmode="decimal" title="0 表示自重"><button type="button" data-step-btn="0.5" title="增加0.5kg">＋</button></span></label>
          </div>
        </div>
      `;
    }).join('');
  }

  // 2. 动作库勾选列表
  const selectedIds = new Set(draftPlanItems.map(i => i.exerciseId));
  const filteredEx = exercises.filter(e => !query || `${e.name} ${e.muscle}`.toLowerCase().includes(query));
  $('planExerciseChoices').innerHTML = filteredEx.map(e => `
    <div class="choice-row">
      <label class="choice-main">
        <input type="checkbox" class="plan-ex-check" value="${escapeHtml(e.id)}" ${selectedIds.has(e.id) ? 'checked' : ''}>
        <span><b>${escapeHtml(e.name)}</b><small style="display:block;color:#8190a2;margin-top:2px">${escapeHtml(e.muscle)} · ${typeLabel(e.type)}</small></span>
      </label>
      <button type="button" class="mini-op-btn choice-edit-btn" data-edit-exercise="${escapeHtml(e.id)}" title="编辑此动作">✎ 编辑</button>
    </div>
  `).join('') || '<p class="empty-state">没有匹配的动作。</p>';
}

function syncDraftItemsFromDom() {
  const cards = Array.from($('selectedPlanItems').querySelectorAll('.selected-plan-card'));
  cards.forEach((card, idx) => {
    if (!draftPlanItems[idx]) return;
    draftPlanItems[idx].sets = clampInt(card.querySelector('.sel-sets')?.value, 1, 20, 3);
    draftPlanItems[idx].target = clampInt(card.querySelector('.sel-target')?.value, 1, 999, 12);
    draftPlanItems[idx].restSeconds = clampInt(card.querySelector('.sel-rest')?.value, 0, 600, 45);
    draftPlanItems[idx].weight = normalizeWeight(card.querySelector('.sel-weight')?.value); // v2.03（需求311）
  });
}

async function handleQuickCustomExerciseForPlan() {
  const name = $('qcName').value.trim();
  if (!name) {
    showToast('请先输入自定义动作名称');
    return;
  }
  syncDraftItemsFromDom();
  const muscle = await addCustomCategory($('qcMuscle').value);
  const type = $('qcType').value;
  const sets = clampInt($('qcSets').value, 1, 20, 3);
  const target = clampInt($('qcTarget').value, 1, 999, 12);
  const restSeconds = clampInt($('qcRest').value, 0, 600, 45);
  const cue = $('qcCue').value.trim();

  const newEx = {
    id: makeId(),
    name,
    muscle,
    type,
    notes: '',
    cue,
    prepSeconds: 5,
    defaultTarget: { sets, target, weight: 0, restSeconds },
    tempoPhases: [],
    videoUrl: '',
    videoBlob: null,
    createdAt: nowIso(),
    builtIn: false
  };
  await put('exercises', newEx);
  draftPlanItems.push({ exerciseId: newEx.id, sets, target, restSeconds, weight: 0 });
  $('qcName').value = '';
  $('qcCue').value = '';
  await renderPlanEditorLists();
  showToast(`已创建“${name}”并加入课程`);
}

async function savePlan(event) {
  event.preventDefault();
  syncDraftItemsFromDom();
  const planName = $('planName').value.trim();
  if (!planName) {
    showToast('请填写课程名称');
    return;
  }
  const exercises = await getAll('exercises');
  const byId = new Map(exercises.map(e => [e.id, e]));
  const oldId = $('planId').value;
  const old = (await getAll('plans')).find(p => p.id === oldId);
  const validItems = draftPlanItems.filter(i => byId.has(i.exerciseId));
  if (!validItems.length) {
    showToast('请至少选择或自定义一个动作');
    return;
  }
  await put('plans', {
    id: oldId || makeId(),
    name: planName,
    items: validItems,
    // v1.58（问题198）：编辑课程时保留置顶与自定义排序，避免保存后置顶状态丢失
    pinned: old?.pinned === true,
    order: typeof old?.order === 'number' ? old.order : undefined,
    createdAt: old?.createdAt || nowIso(),
    updatedAt: nowIso()
  });
  closeDialog('planPreviewDialog');
  closeDialog('planDialog');
  await renderPlans();
  showToast('课程已保存');
}

// ===== 训练进度快照：退出/刷新后保存暂停点，回来询问是否继续 =====
function runnerSnapshotData() {
  if (!runner) return null;
  return {
    planId: runner.planId,
    planName: runner.planName,
    index: runner.index,
    setIndex: runner.setIndex,
    phase: runner.phase,
    remaining: runner.remaining,
    tempoIndex: runner.tempoIndex,
    tempoSecLeft: runner.tempoSecLeft,
    completedRepsInSet: runner.completedRepsInSet,
    elapsedSec: runner.elapsedSec,
    activeMs: getActiveElapsedMs(runner), // v1.90（需求290）：快照保存已累计的有效时间
    sideStage: runner.sideStage,
    enterSideRight: runner.enterSideRight,
    leftDone: runner.leftDone,
    rightDone: runner.rightDone,
    restKind: runner.restKind,
    pendingAdvance: runner.pendingAdvance,
    paused: true,
    session: runner.session,
    // 保存动作项参数：单动作训练没有对应课程，恢复时直接据此重建
    items: (runner.items || []).map(i => ({ exerciseId: i.exerciseId, sets: i.sets, target: i.target, restSeconds: i.restSeconds, weight: normalizeWeight(i.weight) })),
    pausedAt: nowIso()
  };
}

function saveRunnerSnapshot() {
  const data = runnerSnapshotData();
  if (!data) return;
  try { sessionStorage.setItem(RUNNER_SNAPSHOT_KEY, JSON.stringify(data)); } catch (_) {}
}

function clearRunnerSnapshot() {
  try { sessionStorage.removeItem(RUNNER_SNAPSHOT_KEY); } catch (_) {}
}

function loadRunnerSnapshot() {
  try {
    const raw = sessionStorage.getItem(RUNNER_SNAPSHOT_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && data.planId && data.session ? data : null;
  } catch (_) { return null; }
}

// 续练浮窗：有未完成训练且已退出训练界面时显示
function showResumeFloat() {
  const el = $('resumeFloat');
  if (!el) return;
  const snap = loadRunnerSnapshot();
  if (!snap) { el.classList.add('hidden'); return; }
  $('resumeFloatTitle').textContent = snap.planName || '未命名课程';
  const pausedAt = snap.pausedAt ? new Date(snap.pausedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
  $('resumeFloatSub').textContent = pausedAt ? `暂停于 ${pausedAt} · 点击继续` : '点击回到刚才暂停的进度';
  el.classList.remove('hidden');
}
function hideResumeFloat() {
  const el = $('resumeFloat');
  if (el) el.classList.add('hidden');
}

// 从快照恢复训练（浮窗与弹窗共用）
async function resumeTrainingFromSnapshot() {
  const snap = loadRunnerSnapshot();
  if (!snap) { showToast('没有可继续的训练'); return; }
  if (await restoreRunnerFromSnapshot(snap)) {
    $('runnerPlanName').textContent = runner.planName;
    openDialog('runnerDialog');
    renderRunner();
    hideResumeFloat();
    showToast('已恢复上次训练，点底部 ▶ 继续');
  }
}

// v1.90（需求290）：有效锻炼时间——只累计「运动 / 休息」等运行态，暂停（含退出、键盘遮挡等
// 造成的暂停）不计入。实现：runner.activeMs 存已结算的毫秒；runner.activeSince 存当前运行段
// 起始墙钟时间戳，暂停时结算并置空，继续时重新起段。这样即使暂停很久也不会把这段时间算进锻炼时长。
function getActiveElapsedMs(r) {
  if (!r) return 0;
  const acc = Number(r.activeMs) || 0;
  const cur = r.activeSince ? Math.max(0, Date.now() - r.activeSince) : 0;
  return acc + cur;
}
function settleActiveClock() {
  if (!runner || !runner.activeSince) return;
  runner.activeMs = (Number(runner.activeMs) || 0) + Math.max(0, Date.now() - runner.activeSince);
  runner.activeSince = null;
}
function beginActiveClock() {
  if (!runner || runner.paused || runner.activeSince) return;
  runner.activeSince = Date.now();
}
// 本次课程有效用时（暂停不计）：由 activeMs / activeSince 累计，而非墙钟 startedAt 差值
function formatElapsedClock(ms) {
  const secs = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function updateRunnerClock() {
  const el = $('runnerClock');
  if (!el || !runner) return;
  el.textContent = formatElapsedClock(getActiveElapsedMs(runner));
}
function startRunnerClock() {
  stopRunnerClock();
  updateRunnerClock();
  runnerClockTimer = setInterval(updateRunnerClock, 1000);
}
function stopRunnerClock() {
  if (runnerClockTimer) { clearInterval(runnerClockTimer); runnerClockTimer = null; }
}

// 暂停当前训练：停止计时器、视频、语音，并保存快照
function pauseRunner() {
  if (!runner || runner.phase === 'done') return;
  stopRunnerTimer();
  const video = $('runnerVideo');
  if (video && typeof video.pause === 'function') video.pause();
  cancelSpeech();
  settleActiveClock(); // v1.90（需求290）：结算有效时间，暂停段不计入
  runner.paused = true;
  saveRunnerSnapshot();
  renderRunner();
  showToast('训练已暂停，进度已保存');
}

// 继续训练：清除暂停标记，按当前阶段重启计时/节拍/视频
function resumeRunner() {
  if (!runner) return;
  runner.paused = false;
  beginActiveClock(); // v1.90（需求290）：从继续这一刻重新起段，之前暂停时间不计入
  clearRunnerSnapshot();
  hideResumeFloat();
  const exercise = currentRunnerItem()?.exercise;
  if (runner.phase === 'work' && exercise) {
    const hasTempo = Array.isArray(exercise.tempoPhases) && exercise.tempoPhases.length > 0;
    if (hasTempo) startTempoPhase(runner.tempoIndex || 0);
    else if (!exercise.pureVideo) startPlainTickLoop(true);
  } else if (runner.phase === 'prepare') {
    startCountdownLoop('prepare');
  } else if (runner.phase === 'rest') {
    startCountdownLoop('rest');
  }
  renderRunner();
  // 恢复路径不经过 setupRunnerPhase，这里补绑定播放、取消静音与播完推进
  if (runner.phase === 'video') {
    const freshVideo = $('runnerVideo');
    if (freshVideo) {
      // v1.49：续练由点击手势触发，统一走封装——开声音、不自动全屏、播完按组数推进
      bindPureVideoAutoplay(freshVideo, {
        loop: false,
        unmuteOnStart: true,
        fullscreenOnStart: false,
        onEnded: () => { if (runner && runner.phase === 'video') advanceAfterSet(); }
      });
    }
  }
}

// 从快照恢复训练状态（重新载入动作数据）
async function restoreRunnerFromSnapshot(snap) {
  const all = await getAll('exercises');
  const map = new Map(all.map(e => [e.id, e]));
  let items = [];
  // 优先用快照里的动作项参数（兼容单动作训练；课程训练同样够用）
  if (Array.isArray(snap.items) && snap.items.length) {
    items = snap.items.map(i => ({ ...i, exercise: map.get(i.exerciseId) })).filter(i => i.exercise);
  } else {
    const plan = (await getAll('plans')).find(p => p.id === snap.planId);
    if (!plan) { clearRunnerSnapshot(); return false; }
    items = (plan.items || []).map(i => ({ ...i, exercise: map.get(i.exerciseId) })).filter(i => i.exercise);
  }
  if (!items.length) { clearRunnerSnapshot(); return false; }
  runner = {
    planId: snap.planId,
    planName: snap.planName,
    items,
    index: snap.index || 0,
    setIndex: snap.setIndex || 1,
    session: snap.session,
    phase: snap.phase || 'work',
    remaining: snap.remaining || 0,
    tempoIndex: snap.tempoIndex || 0,
    tempoSecLeft: snap.tempoSecLeft || 0,
    completedRepsInSet: snap.completedRepsInSet || 0,
    elapsedSec: snap.elapsedSec || 0,
    activeMs: Number(snap.activeMs) || 0, // v1.90（需求290）：恢复已累计的有效时间
    activeSince: null, // 恢复后仍处于暂停态，用户点继续时由 beginActiveClock 起段
    sideStage: snap.sideStage || null,
    enterSideRight: Boolean(snap.enterSideRight),
    leftDone: snap.leftDone ?? null,
    rightDone: snap.rightDone ?? null,
    restKind: snap.restKind || null,
    pendingAdvance: snap.pendingAdvance || null,
    paused: true
  };
  runner.planCompletedCount = await getPlanCompletedCount(runner.planId, runner.planName);
  return true;
}

// 训练执行器（5秒起势准备 + 多阶段呼吸节拍引导 + 语音播报）
async function startPlan(id) {
  // 同一会话内：若该课程有未完成的快照，直接续练，不重新开始
  const snap = loadRunnerSnapshot();
  if (snap && snap.planId === id) {
    if (await restoreRunnerFromSnapshot(snap)) {
      $('runnerPlanName').textContent = runner.planName;
      openDialog('runnerDialog');
      renderRunner();
      hideResumeFloat();
      showToast('已回到上次暂停的进度，点 ▶ 继续');
      return;
    }
  }
  clearRunnerSnapshot();
  hideResumeFloat();
  const plan = (await getAll('plans')).find(p => p.id === id);
  if (!plan) return;
  const all = await getAll('exercises');
  const map = new Map(all.map(e => [e.id, e]));
  const items = plan.items.map(i => ({ ...i, exercise: map.get(i.exerciseId) })).filter(i => i.exercise);
  if (!items.length) {
    showToast('课程没有可用动作');
    return;
  }

  await launchRunner(plan.id, plan.name, items);
}

// 公共：用给定动作项启动训练执行器（课程训练与单动作训练共用）
// v1.67（问题231）：同名课程累计完成次数（含本次）。只统计训练，不含运动打卡。
// v1.85（需求282）：改成「稳定 ID 优先 + 课程名兜底」。原来只按 planName 精确匹配，
// v1.94（需求293）：课程主体归一化，用于把「同一套训练的不同周/不同导入副本」合并统计。
// 去掉星期前缀（周一·/星期四）、导入另存为追加的日期后缀（12-25 / 2026-12-25）、
// 末尾序号（-2 / （3））、以及轻量/加强等强度修饰，保留真正的训练部位主体。
// 例如「周一·胸臂肩背腹」「周四·胸臂肩背腹」「周六·胸臂肩背腹（轻量）」→ 胸臂肩背腹；
// 「臀腿」「臀腿 12-25」「周日·轻量臀腿」→ 臀腿。
function planSubjectKey(raw) {
  let s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^(?:周|星期)[一二三四五六日天][\s·:：.\-]*/, '');
  s = s.replace(/^(?:轻量|轻度|加强|强化|进阶)/, '');
  s = s.replace(/(?:轻量|轻度|加强|强化|进阶)$/, '');
  s = s.replace(/[（(][^）)]*(?:第?\d{1,2}周|\d{1,2}月\d{1,2}日|20\d{2}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}[-./]\d{1,2})[^）)]*[）)]\s*$/i, '');
  s = s.replace(/[\s_\-—（）()\[\]]*(?:20\d{2}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}[-./]\d{1,2})(?:-\d+)?\s*$/i, '');
  s = s.replace(/[\s_\-—（）()\[\]]+\d{1,2}\s*$/, '');
  s = s.replace(/[（(]\s*(?:轻量|轻度|加强|强化|进阶)\s*[）)]/g, '');
  s = s.replace(/(?:^|[\s·:：\-—])(?:轻量|轻度|加强|强化|进阶)(?=[\s·:：\-—]|$)/g, ' ');
  s = s.replace(/[\s·:：\-—_（）()\[\]、,，]+/g, '');
  return s;
}

// 公共：统计本课程「已保存的历史训练次数」（不含未开始的本次）。只统计 FitLog 训练，不含运动打卡。
// v1.85（需求282）：稳定 ID 优先 + 名字兜底；
// v1.94（需求293）：进一步按「课程主体」合并——跨周换课表、导入另存为新课程、
// 计划 ID 变了或标题带星期/日期/轻量后缀，只要主体一样就累计，不再分开统计。
// 单动作训练（single:动作ID）保持独立，不参与主体合并，避免不同单动作被误算到一起。
// v1.95（需求294）：抽为公共函数，课程详情「本课程已训练XX次」与结束页累计次数共用同一口径。
async function countPlanTrainingSessions(planId, planName) {
  try {
    const id = String(planId || '').trim();
    const name = String(planName || '').trim();
    const isSingle = id.startsWith('single:');
    if (!id && !name) return 0;
    const [sessions, plans] = await Promise.all([getAll('sessions'), getAll('plans')]);
    const idToName = new Map(plans.map(p => [String(p.id || ''), String(p.name || '')]));
    let subject = isSingle ? '' : planSubjectKey(name || idToName.get(id));
    // 当前计划只给了 ID、没有名字时，从同 ID 的历史记录里补出主体
    if (!isSingle && !subject) {
      const hit = sessions.find(s => s && s.kind !== 'checkin' && String(s.planId || '') === id && s.planName);
      subject = planSubjectKey(hit?.planName);
    }
    return sessions.filter(s => {
      if (!s || s.kind === 'checkin') return false;
      const sid = String(s.planId || '');
      const sname = String(s.planName || '');
      if (isSingle || sid.startsWith('single:')) {
        if (id && sid === id) return true;
        return Boolean(name && !isSingle && sname === name);
      }
      if (id && sid === id) return true;
      if (!subject) return Boolean(name && sname === name);
      return planSubjectKey(sname || idToName.get(sid)) === subject;
    }).length;
  } catch (_) { return 0; }
}

// 公共：统计本课程累计完成次数（含本次）。只统计 FitLog 训练，不含运动打卡。
async function getPlanCompletedCount(planId, planName) {
  try {
    return (await countPlanTrainingSessions(planId, planName)) + 1;
  } catch (_) { return 1; }
}

async function launchRunner(planId, planName, items) {
  videoEnterFromGesture = false;
  const firstEx = items[0].exercise;
  const firstPure = Boolean(firstEx.pureVideo);
  const prepSec = clampInt(firstEx.prepSeconds, 0, 30, firstPure ? 10 : 5);
  runner = {
    planId,
    planName,
    items,
    index: 0,
    setIndex: 1,
    session: {
      id: makeId(),
      planId,
      planName,
      startedAt: nowIso(),
      localDate: isoDateLocal(new Date()), // v1.68（问题235）：训练当天本地日期，课表判定优先用
      endedAt: null,
      durationSeconds: 0,
      exercises: []
    },
    phase: prepSec > 0 ? 'prepare' : (firstPure ? 'video' : 'work'),
    remaining: prepSec > 0 ? prepSec : 0,
    // v1.90（需求290）：有效锻炼时间累计（暂停不计）。起段从现在开始。
    activeMs: 0,
    activeSince: Date.now(),
    // 节拍状态
    tempoIndex: 0,
    tempoSecLeft: 0,
    completedRepsInSet: 0,
    pendingAdvance: null
  };

  runner.planCompletedCount = await getPlanCompletedCount(planId, planName);
  await requestWakeLock();
  $('runnerPlanName').textContent = planName;
  // v1.85（需求280）：新训练开始时清零进度条的只前进记忆值，否则上一场残留的高百分比
  // 会让 Math.max(last, pct) 把新训练的进度条一直顶在旧值，看起来像进度条错乱。
  const progressBar = $('runnerProgressBar');
  if (progressBar) { progressBar.dataset.workPct = '0'; progressBar.style.width = '0%'; }
  setupRunnerPhase(true);
  openDialog('runnerDialog');
}

// 单动作训练：打开设置弹窗
let singleTrainExerciseId = null;
let singleTrainExercise = null; // v1.77（需求5）：缓存当前动作，供参数变化时实时估算
async function openSingleTrainDialog(id) {
  const ex = (await getAll('exercises')).find(x => x.id === id);
  if (!ex) { showToast('动作不存在'); return; }
  singleTrainExerciseId = id;
  singleTrainExercise = ex;
  const isTime = ex.type === 'time';
  $('singleTrainTitle').textContent = `${ex.name} · 单动作训练`;
  $('singleTrainHint').textContent = isTime
    ? '这是计时型动作，按下方秒数完成每组。'
    : '只训练这一个动作，设置好后点「开始训练」。';
  const targetLabel = $('singleTargetLabel');
  if (targetLabel) targetLabel.textContent = isTime ? '每组秒数' : '每组次数';
  $('singleSets').value = clampInt(ex.defaultTarget?.sets, 1, 99, 1);
  $('singleRest').value = clampInt(ex.defaultTarget?.restSeconds, 0, 600, 40);
  // v1.77（需求5）：默认次数取动作设置，参数一变就实时算预计用时
  $('singleTarget').value = clampInt(ex.defaultTarget?.target, 1, 9999, isTime ? 30 : 12);
  if ($('singleWeight')) $('singleWeight').value = normalizeWeight(ex.defaultTarget?.weight ?? 0); // v2.03（需求311）
  updateSingleEstimate(ex);
  openDialog('singleTrainDialog');
}

// v1.77（需求5）：按当前设置的参数实时估算单动作预计用时（复用课程估算逻辑）
function updateSingleEstimate(exercise) {
  const box = $('singleEstimateBox');
  const out = $('singleEstimate');
  if (!box || !out) return;
  if (!exercise) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const sets = clampInt($('singleSets')?.value, 1, 99, 1);
  const target = clampInt($('singleTarget')?.value, 1, 9999, 12);
  const rest = clampInt($('singleRest')?.value, 0, 600, 40);
  const secs = estimatePlanItemSeconds({ sets, target, restSeconds: rest }, exercise);
  out.textContent = secs > 0 ? Math.max(1, Math.round(secs / 60)) : 0;
}

// 单动作训练：按设置启动训练
async function startSingleTraining() {
  if (!singleTrainExerciseId) return;
  const ex = (await getAll('exercises')).find(x => x.id === singleTrainExerciseId);
  if (!ex) { showToast('动作不存在'); return; }
  const sets = clampInt($('singleSets').value, 1, 99, 1);
  const target = clampInt($('singleTarget').value, 1, 9999, 12);
  const restSeconds = clampInt($('singleRest').value, 0, 600, 40);
  const weight = normalizeWeight($('singleWeight')?.value); // v2.03（需求311）
  const items = [{ exerciseId: ex.id, sets, target, restSeconds, weight, exercise: ex }];
  closeDialog('singleTrainDialog');
  await launchRunner(`single:${ex.id}`, `${ex.name}（单动作）`, items);
}

function currentRunnerItem() {
  return runner?.items[runner.index];
}
// v1.70（问题239）：是否单动作训练（课程训练没有「加练一组」按钮）
function isSingleTraining() {
  return Boolean(runner && typeof runner.planId === 'string' && runner.planId.startsWith('single:'));
}

// 左右两侧分步：左做完→切换休息→右做完→本组结束
function isSplitSide(exercise) {
  return Boolean(exercise?.leftRight) || exercise?.type === 'side';
}
// v2.01（需求305/306）：休息界面按「接下来要做的那一侧」显示侧别前缀。
// 左侧做完进入切换休息 → 显示「右侧」；右侧做完进入组间/动作间休息 → 不再显示「右侧」；
// 若下一项是分左右侧动作（含同动作下一组从左侧重新开始）→ 显示「左侧」。
function runnerRestSideLabel() {
  if (!runner || runner.phase !== 'rest') return '';
  if (runner.restKind === 'switch') return '右侧';
  const adv = runner.pendingAdvance;
  const nextEx = adv ? runner.items[adv.index]?.exercise : null;
  return nextEx && isSplitSide(nextEx) ? '左侧' : '';
}
const SIDE_SWITCH_SECONDS = 20;

function setupRunnerPhase(isFirstStart = false, opts = {}) {
  stopRunnerTimer();
  if (!runner) return;
  const item = currentRunnerItem();
  const exercise = item.exercise;
  // v1.66（问题224）：iOS 上只要离开 video 阶段（进休息、进下一组准备、训练结束），
  // 就先退出原生全屏。否则全屏播放器会挡住休息倒计时，且下一组会在同一个全屏里继续播。
  // 仍在 video 阶段时不动（用户手动点视频进的全屏要保留）。
  if (isIOSDevice() && runner.phase !== 'video') {
    const pv = $('runnerVideo');
    if (pv && isVideoFullscreen(pv)) exitVideoFullscreen(pv);
  }
  const hasTempo = Array.isArray(exercise.tempoPhases) && exercise.tempoPhases.length > 0;
  const split = isSplitSide(exercise);
  // v1.50：fromPrepareVideo=true 表示从准备阶段原地交接，video 元素不能重建
  const fromPrepareVideo = opts.fromPrepareVideo === true;
  // v1.64（问题218）：同一纯视频动作的多组流转（视频→组间休息→再次准备→视频）
  // 全程复用同一个 video 元素。iOS 对动态重建的 blob 视频自动播放极不可靠，
  // 休息/重新准备阶段一旦重建，第 2 组起 prepare 与正式阶段都不会自动播放。
  const reuseVideo = opts.reuseVideo === true;

  // 纯视频跟练：准备倒计时结束后直接进入视频，不播报多余语音，自动播放并尝试全屏
  if (exercise.pureVideo && runner.phase === 'video') {
    runner.tempoIndex = 0;
    runner.completedRepsInSet = 0;
    const reusableVideo = (fromPrepareVideo || reuseVideo) ? $('runnerVideo') : null;
    renderRunner({ preserveVideo: Boolean(reusableVideo) });
    const videoEl = $('runnerVideo');
    if (videoEl) {
      // v1.47（问题174-2）：只认显式手势标记，绝不用 navigator.userActivation——
      // 倒计时回调里它会误报 true，导致尝试「取消静音+全屏」被 Safari 直接暂停。
      // 只有点「立即开始」这类真实点击才会置 videoEnterFromGesture=true（用后即清）；
      // 自然倒计时结束时为 false，iOS 保持静音自动播放，确保能播起来。
      const fromGesture = videoEnterFromGesture === true;
      videoEnterFromGesture = false;
      // v1.50：从准备阶段过来时复用正在播放的 video（root fix：不重建 = 不会中断自动播放）
      const handedOff = reusableVideo && handoffPrepareVideoToRun(videoEl, {
        fromGesture,
        onEnded: () => { if (runner && runner.phase === 'video') advanceAfterSet(); }
      });
      if (!handedOff) {
        bindPureVideoAutoplay(videoEl, {
          loop: false, // 结束准备阶段的循环预览，正式跟练只播一遍
          unmuteOnStart: fromGesture,
          fullscreenOnStart: fromGesture,
          onEnded: () => { if (runner && runner.phase === 'video') advanceAfterSet(); }
        });
      }
    } else {
      showToast('该纯视频动作没有视频，已自动跳过');
      setTimeout(() => {
        if (runner && runner.phase === 'video') advanceAfterSet();
      }, 900);
    }
    return;
  }

  // 起势准备缓冲（纯视频动作同样适用，默认 10 秒）
  if (runner.phase === 'prepare') {
    const prepSec = clampInt(exercise.prepSeconds, 0, 30, exercise.pureVideo ? 10 : 5);
    runner.prepareQuickStart = false;
    runner.remaining = prepSec;
    runner.completedRepsInSet = 0;
    runner.leftDone = null;
    runner.rightDone = null;
    if (split) { runner.sideStage = 'left'; runner.enterSideRight = false; }
    else runner.sideStage = null;
    // 起势准备阶段只念一次「动作要领」（notes，缺省时用 cue），并先清空旧队列。
    // 不再播计划名/动作名/组数等冗长开场，避免要领被拖到进入动作之后才念；
    // 次数型与计时型统一在此念要领，进入动作后一律直接报数，不再念长句。
    cancelSpeech();
    const leadText = (exercise.notes || exercise.cue || '').trim();
    const leadParts = splitIntoSentences(leadText);
    if (leadParts.length) {
      // 逐句播（每句独立入队），避免单条超长文本被安卓系统回收、中途“没声音”
      leadParts.forEach((part, idx) => speak(part, idx === 0, 'key'));
    }
    renderRunner({ preserveVideo: reuseVideo });
    // v1.47（问题174-1）：准备阶段静音预览播放视频。
    // iOS Safari 对动态插入的 blob 源仅靠 autoplay 属性经常不触发，必须显式 play()；
    // 静音 + playsinline 是 iOS 允许自动播放的前提。准备阶段循环预览，进 video 阶段再取消 loop。
    if (exercise.pureVideo) {
      // v1.49：准备阶段静音循环预览，统一走 bindPureVideoAutoplay（静音不打断要领播报，不进全屏）
      const pv = $('runnerVideo');
      if (pv) {
        // v1.64（问题218）：复用的 video 处于 ended 状态时先回到开头，确保循环预览重新开始
        try { if (pv.ended) pv.currentTime = 0; } catch (_) {}
        // loop 预览、静音（含安卓）、不进全屏；onended 由封装默认置空，不触发任何推进
        bindPureVideoAutoplay(pv, { loop: true, unmuteOnStart: false, fullscreenOnStart: false, forceMuted: true });
      }
    }
    startCountdownLoop('prepare');
  } else if (runner.phase === 'work') {
    // 进入动作前清空准备阶段残留的要领队列，保证动作一开始就直接报 1、2、3
    cancelSpeech();
    runner.tempoIndex = 0;
    runner.completedRepsInSet = 0;
    runner.elapsedSec = 0;
    if (split) {
      if (runner.enterSideRight) {
        runner.sideStage = 'right';
        runner.enterSideRight = false;
      } else {
        runner.sideStage = 'left';
        runner.leftDone = null;
        runner.rightDone = null;
      }
    } else {
      runner.sideStage = null;
    }
    // v1.70（问题237/238）：是否延迟 1 秒再开始；状态在渲染前置位，渲染函数据此显示「准备」
    runner.startDelayPending = opts.startDelay === true;
    renderRunner();
    const sideName = split ? (runner.sideStage === 'left' ? '左侧' : '右侧') : '';
    // v1.70（问题237/238）：真正开始计时/节拍/报数的动作，可被延迟 1 秒执行。
    const beginWorkTiming = () => {
      if (!runner || runner.phase !== 'work' || runner.paused) return;
      if (hasTempo) {
        if (split) speak(`${sideName}，${exercise.name}，第${runner.setIndex}组。`, true, 'key');
        // 非左右侧：开场与要领已在准备阶段播完，这里直接报数 1、2、3
        startTempoPhase(0);
      } else {
        // 计时型动作同理：要领已在准备阶段播完，仅左右侧需要提示侧别
        if (split) speak(`${sideName}，第${runner.setIndex}组，开始计时。`, true, 'key');
        startPlainTickLoop();
      }
    };
    if (runner.startDelayPending) {
      startDelayHandle = setTimeout(() => {
        startDelayHandle = null;
        if (!runner || runner.phase !== 'work') return;
        runner.startDelayPending = false;
        beginWorkTiming();
      }, 1000);
    } else {
      beginWorkTiming();
    }
  } else if (runner.phase === 'rest') {
    const isSwitch = runner.restKind === 'switch';
    runner.remaining = isSwitch ? SIDE_SWITCH_SECONDS : clampInt(item.restSeconds, 0, 600, 30);
    playRestStartCue();
    // v1.65（问题221）：iOS 纯视频播完进休息时，播报不能放在 video 的 ended 媒体事件上下文里——
    // iOS 会吞掉这次 speechSynthesis，导致「本组完成，休息 X 秒」念不出来。
    // 处理：先暂停残留视频释放媒体会话，再把播报延后到事件之外；安卓与其他动作维持同步播报。
    const iosVideoRest = isIOSDevice() && Boolean(exercise.pureVideo);
    if (iosVideoRest) {
      const rv = $('runnerVideo');
      if (rv) { try { if (!rv.paused) rv.pause(); } catch (_) {} }
    }
    const announceRest = () => {
      if (!runner || runner.phase !== 'rest') return;
      if (isSwitch) {
        speak(`左侧完成，休息${SIDE_SWITCH_SECONDS}秒，调整到右侧后继续。`, true, 'key');
      } else {
        // v1.59（问题204）：休息开始时播报下一个动作的名称（组间休息为同动作下一组，名称一致）
        const nextName = runner.pendingAdvance
          ? (runner.items[runner.pendingAdvance.index]?.exercise?.name || '下一动作')
          : '下一动作';
        // v2.01（需求305）：下一项是左右侧动作时，播报也带上「左侧」
        const nextSide = runnerRestSideLabel();
        speak(`本组完成，休息${runner.remaining}秒，接下来是${nextSide || ''}${nextName}。`, true, 'key');
      }
    };
    if (iosVideoRest) {
      cancelSpeech();
      setTimeout(announceRest, 140);
    } else {
      announceRest();
    }
    renderRunner({ preserveVideo: reuseVideo });
    startCountdownLoop('rest');
  } else if (runner.phase === 'done') {
    renderRunner();
    speak('训练课程已经全部完成，太棒了！', true, 'key');
  }
}

// v1.46：计时型动作统一显示「剩余秒数」（从目标倒数到 0）
// v1.85（需求281）：向上取整显示整数秒——计时型节拍段可能是 0.5 秒，内部 elapsedSec 按真实
// 时间以 0.5 为粒度累加，若直接显示小数会出现「整数倒数却每 0.5 秒跳一次」的观感；
// 取整后整秒倒计时每秒跳一次，与节拍滴声（按节拍间隔）互不干扰。
function getTimedRemaining() {
  const item = runner ? currentRunnerItem() : null;
  const target = Math.max(0, Number(item?.target ?? item?.exercise?.defaultTarget?.target ?? 0) || 0);
  return Math.max(0, Math.ceil(target - (runner?.elapsedSec || 0)));
}

// v1.75（问题255）：训练中按当前组的实际进度实时推进顶部进度条
function updateWorkProgressBar() {
  const bar = $('runnerProgressBar');
  if (!bar || !runner || runner.phase !== 'work') return;
  const item = currentRunnerItem();
  if (!item) return;
  const ex = item.exercise;
  const totalSets = Math.max(1, runner.items.reduce((sum, it) => sum + (Number(it.sets) || 1), 0));
  const doneBefore = runner.items.slice(0, runner.index).reduce((sum, it) => sum + (Number(it.sets) || 1), 0);
  let frac = 0;
  if (ex?.type === 'time') {
    const targetSec = Math.max(0, Number(item.target ?? ex.defaultTarget?.target ?? 0) || 0);
    frac = targetSec > 0 ? Math.min(1, (runner.elapsedSec || 0) / targetSec) : 0;
  } else {
    const target = Math.max(1, Number(item.target ?? ex.defaultTarget?.target ?? 1) || 1);
    const cycle = (ex.tempoPhases || []).reduce((sum, p) => sum + clampSeconds(p.seconds, 0.5, 120, 1), 0);
    const repFrac = cycle > 0 && runner.tempoSecLeft != null
      ? Math.max(0, Math.min(1, 1 - runner.tempoSecLeft / cycle)) : 0;
    frac = Math.min(1, ((runner.completedRepsInSet || 0) + repFrac) / target);
  }
  const raw = ((doneBefore + (runner.setIndex - 1) + frac) / totalSets) * 100;
  const pct = Math.max(0, Math.min(100, raw));
  // 左右分步切换时当前组进度会归零，进度条只前进不后退
  const last = Number(bar.dataset.workPct) || 0;
  const shown = Math.max(last, pct);
  bar.dataset.workPct = String(shown);
  bar.style.width = `${shown}%`;
}

// 更新页面最下方的大倒计时数字
function updateTempoNumber() {
  const item = runner ? currentRunnerItem() : null;
  // 计时型显示剩余秒数，次数型显示当前节拍剩余秒
  const val = item?.exercise?.type === 'time'
    ? getTimedRemaining()
    : Math.max(0, runner?.tempoSecLeft || 0);
  const main = $('runnerNumber');
  if (main) main.textContent = val;
  const reps = $('repsDone');
  if (reps && item?.exercise?.type === 'time') reps.textContent = val;
}

// 简洁节拍：滴声按节拍间隔响（整数节拍每秒、0.5 节拍每半秒，v1.84 需求279）；一次动作开始前只报纯数字（1、2、3…）
// 达到目标次数后自动进入休息 → 自动下一组 / 下一动作；左右侧动作按左→切换→右分步
function startTempoPhase(phaseIdx) {
  stopRunnerTimer();
  if (!runner || runner.phase !== 'work') return;
  const item = currentRunnerItem();
  const exercise = item.exercise;
  const phases = exercise.tempoPhases || [];
  if (!phases.length) return;

  runner.tempoIndex = phaseIdx % phases.length;
  const p = phases[runner.tempoIndex];
  runner.tempoSecLeft = clampSeconds(p.seconds, 0.5, 120, 3);
  // 计时型动作带节拍时按真实秒数计时，而不是按节拍轮数（否则 40 秒会被做成 40 轮）
  const isTimed = exercise.type === 'time';
  // v1.83（需求276）：次数型节拍按当前段秒数的粒度倒计时——整数节拍每秒减 1（数字按整数跳：3→2→1），
  // 小数节拍每半秒减 0.5（2.5→2→1.5…）。两种步长总时长相同；次数型滴声按节拍间隔响（需求279）。计时型不动，保持真实秒累计。
  const wholeStep = !isTimed && Number.isInteger(runner.tempoSecLeft);
  const beatStep = wholeStep ? 1 : 0.5;
  const beatTickMs = wholeStep ? 1000 : 500;
  const targetSec = isTimed ? Math.max(0, Number(item.target ?? exercise.defaultTarget?.target ?? 0) || 0) : 0;
  if (isTimed && !runner.plainCueFired) runner.plainCueFired = { ten: false, half: false, left: false, done: false, lastCueSec: -1 };

  // 一次动作开始前：只报数字，不说“第几个”（计时型不报数）
  if (!isTimed && phaseIdx === 0) {
    const nextNum = runner.completedRepsInSet + 1;
    speak(String(nextNum), true, 'count');
    // 第 3 次、之后每完成 5 次插播专属语音播报（数字滴声之后播）：完成数 = 3、8、13…
    // 例如做了 8 个，报数 9 的滴声之后播一次；总次数自动取动作默认目标参数
    const rawTarget = Number(item.target ?? exercise.defaultTarget?.target);
    const totalTarget = Number.isFinite(rawTarget) && rawTarget > 0 ? rawTarget : 0;
    const cueText = (exercise.cue || '').trim();
    const done = runner.completedRepsInSet;
    if (cueText && done >= 3 && (done - 3) % 5 === 0
        && (!totalTarget || done < totalTarget)) {
      speak(cueText, false, 'key');
    }
  }

  renderRunner();

  timerHandle = setInterval(() => {
    if (!runner || runner.phase !== 'work') {
      stopRunnerTimer();
      return;
    }
    runner.tempoSecLeft -= beatStep;
    // v1.84（需求279）：次数型滴声跟随节拍间隔——每个节拍 tick 响一次。
    // 整数节拍 beatTickMs=1000 → 每秒一响；0.5 节拍 beatTickMs=500 → 每 0.5 秒一响（如开合步）。
    // 计时型动作仍维持原来的每秒一声（tickAccum 攒满 1 秒），不受节拍步长影响。
    if (isTimed) {
      runner.tickAccum = (runner.tickAccum || 0) + beatStep;
      if (runner.tickAccum >= 1) { runner.tickAccum -= 1; playTickCue(); }
    } else {
      playTickCue();
    }
    updateTempoNumber();
    updateWorkProgressBar();

    // 计时型：按真实秒数累计，大数字从目标倒数到 0，到点自动结算
    // v1.85（需求281）：原来无论 tick 是 1000ms 还是 500ms 都固定 +1 秒，
    // 整数节拍段(1000ms)没问题，但小数节拍段(500ms)会每半秒加 1 秒 → 计时快一倍、
    // 整数倒计时每 0.5 秒跳一次、很快归零并停在 0。改为按 tick 实际时长累加，
    // 1000ms +1 / 500ms +0.5，两种情况都是真实秒；显示层用 Math.ceil 保持整数。
    if (isTimed) {
      runner.elapsedSec = (runner.elapsedSec || 0) + beatTickMs / 1000;
      const sec = runner.elapsedSec;
      updateTempoNumber();
      if (targetSec >= 1 && runner.plainCueFired) {
        const fired = runner.plainCueFired;
        const cueText = (exercise.cue || '').trim();
        const halfSec = Math.floor(targetSec / 2);
        const playCueOnce = () => { if (fired.lastCueSec !== sec) { fired.lastCueSec = sec; speak(cueText, false, 'key'); } };
        if (cueText && sec >= 10 && !fired.ten && 10 < targetSec) { fired.ten = true; playCueOnce(); }
        if (cueText && halfSec >= 2 && sec >= halfSec && !fired.half) { fired.half = true; playCueOnce(); }
        if (targetSec > 10 && sec >= targetSec - 10 && !fired.left) { fired.left = true; speak('最后10秒，坚持住', false, 'key'); }
        if (!fired.done && sec >= targetSec) {
          fired.done = true;
          stopRunnerTimer();
          speak('时间到，本组完成', false, 'key');
          onSideOrSetComplete();
          return;
        }
      }
    }

    if (runner.tempoSecLeft > 0) return;

    const nextIdx = runner.tempoIndex + 1;
    if (nextIdx < phases.length) {
      startTempoPhase(nextIdx);
    } else {
      // 一轮节拍走完
      if (isTimed) {
        // 计时型：一轮节拍结束后继续下一轮；到点兜底自动结算（正常已在上方处理）
        if (targetSec > 0 && (runner.elapsedSec || 0) >= targetSec) {
          stopRunnerTimer();
          onSideOrSetComplete();
          return;
        }
        startTempoPhase(0);
        return;
      }
      // 次数型：一轮节拍走完 = 完成一次
      runner.completedRepsInSet += 1;
      const repsDoneEl = $('repsDone');
      if (repsDoneEl) repsDoneEl.textContent = runner.completedRepsInSet;
      const targetReps = item.target || exercise.defaultTarget?.target;
      if (targetReps && runner.completedRepsInSet >= targetReps) {
        stopRunnerTimer();
        onSideOrSetComplete();
      } else {
        startTempoPhase(0);
      }
    }
  }, beatTickMs);
}

// 一次目标达成后：左右侧分步先切到另一侧，否则自动结算本组并进入休息
function onSideOrSetComplete() {
  if (!runner) return;
  const item = currentRunnerItem();
  const exercise = item.exercise;
  const isTimed = exercise.type === 'time';
  const doneValue = isTimed ? Math.max(0, runner.elapsedSec || 0) : runner.completedRepsInSet;
  if (!isTimed) speak(String(doneValue), true, 'count');

  if (isSplitSide(exercise)) {
    if (runner.sideStage === 'left') {
      runner.leftDone = doneValue;
      beginSideSwitch();
      return;
    }
    runner.rightDone = doneValue;
  }
  autoCompleteSet();
}

// 左侧完成 → 20 秒切换休息 → 右侧
function beginSideSwitch() {
  stopRunnerTimer();
  runner.restKind = 'switch';
  runner.pendingAdvance = { index: runner.index, setIndex: runner.setIndex, sideSwitch: true };
  runner.phase = 'rest';
  setupRunnerPhase(false);
}

// 无节拍计时型动作（如平板支撑）：每秒滴一声，按时间节点插播语音
function startPlainTickLoop(keepElapsed = false) {
  stopRunnerTimer();
  if (!runner || runner.phase !== 'work') return;
  const item = currentRunnerItem();
  const exercise = item?.exercise;
  const targetSec = Math.max(0, Number(item?.target ?? exercise?.defaultTarget?.target ?? 0) || 0);
  // 动作要领已在起势准备阶段念完；这里只播「专属语音播报」内容，不再混入 notes 或重复播
  const cueText = (exercise?.cue || '').trim();
  const isTimed = exercise?.type === 'time';

  if (!keepElapsed) runner.elapsedSec = 0;
  // 续练时不重复播已播过的时间节点，但保留「到点」兜底
  runner.plainCueFired = { ten: keepElapsed, half: keepElapsed, left: keepElapsed, done: false, lastCueSec: -1 };
  // v1.46：计时型从目标秒数开始倒数显示
  updateTempoNumber();

  timerHandle = setInterval(() => {
    if (!runner || runner.phase !== 'work') { stopRunnerTimer(); return; }
    runner.elapsedSec = (runner.elapsedSec || 0) + 1;
    playTickCue();
    const sec = runner.elapsedSec;
    updateTempoNumber();

    if (!isTimed || targetSec < 1) return;
    const fired = runner.plainCueFired;
    const halfSec = Math.floor(targetSec / 2);

    // 10 秒节点、过半节点：各播一次专属语音播报内容（同一秒只播一次，避免重复）
    const playCueOnce = () => { if (fired.lastCueSec !== sec) { fired.lastCueSec = sec; speak(cueText, false, 'key'); } };
    if (cueText && sec >= 10 && !fired.ten && 10 < targetSec) {
      fired.ten = true;
      playCueOnce();
    }
    if (cueText && halfSec >= 2 && sec >= halfSec && !fired.half) {
      fired.half = true;
      playCueOnce();
    }
    // 剩 10 秒：播「最后10秒，坚持住」
    if (targetSec > 10 && sec >= targetSec - 10 && !fired.left) {
      fired.left = true;
      speak('最后10秒，坚持住', false, 'key');
    }
    // v1.46：到点自动结算本组，进入休息 / 下一组，不再需要手动点完成
    if (!fired.done && sec >= targetSec) {
      fired.done = true;
      stopRunnerTimer();
      speak('时间到，本组完成', false, 'key');
      onSideOrSetComplete();
    }
  }, 1000);
}

function startCountdownLoop(mode) {
  stopRunnerTimer();
  if (!runner || runner.phase !== mode) return;
  // v1.56（问题196）：iOS Safari 上开剩余动作预览时，1 秒定时器可能被节流/掉帧，
  // 旧写法每拍只减 1，于是背后倒计时看起来「卡住几秒再跳一下」。
  // 改为绝对结束时间驱动 + 250ms 轮询：数字始终按真实时间对齐，掉帧后下一拍立即补上；
  // 只在数字变化时才写 DOM，提示音也只对当前秒播一次，不会补播一串历史滴声。
  runner.countdownDeadline = Date.now() + Math.max(0, runner.remaining) * 1000;
  runner.countdownLastSec = runner.remaining;
  runner.countdownLastSpoken = null;
  timerHandle = setInterval(() => {
    if (!runner || runner.phase !== mode || runner.paused) {
      stopRunnerTimer();
      return;
    }
    const sec = Math.max(0, Math.ceil((runner.countdownDeadline - Date.now()) / 1000));
    if (sec === runner.countdownLastSec && sec > 0) return;
    runner.countdownLastSec = sec;
    runner.remaining = sec;
    // v1.96（需求296）：「立即开始」快进的 4 秒缓冲里不显示 4，
    // 首秒显示 3 并多停 1 秒（实际显示序列 3、3、2、1，共 4 秒）。
    const quickPrepare = mode === 'prepare' && runner.prepareQuickStart === true;
    const displaySec = quickPrepare ? Math.min(3, sec) : sec;
    const numEl = $('runnerNumber');
    if (numEl) numEl.textContent = displaySec;

    // v1.54（问题189）：准备/休息倒计时全程每秒滴一声；最后 3 秒叠加原有强提示与语音报数。
    // 轻滴走 playTickCue（880Hz 短音），音色比报数的双滴更柔，避免全程刺耳。
    if ((mode === 'prepare' || mode === 'rest') && sec > 0) {
      if (displaySec <= 3) {
        if (mode === 'rest') playRestTickCue();
        else playBeep(760, 120, 1);
        // 「3」多停一秒时只报一次数，避免连喊两次「3」
        if (runner.countdownLastSpoken !== displaySec) {
          runner.countdownLastSpoken = displaySec;
          speakCount(String(displaySec));
        }
      } else {
        playTickCue();
      }
    }

    if (sec <= 0) {
      stopRunnerTimer();
      if (mode === 'prepare') {
        runner.prepareQuickStart = false;
        const curEx = currentRunnerItem()?.exercise;
        runner.phase = curEx?.pureVideo ? 'video' : 'work';
        // v1.50：纯视频从准备阶段原地交接（不重建 video），倒计时结束自动播不中断
        setupRunnerPhase(false, { fromPrepareVideo: curEx?.pureVideo === true });
      } else if (mode === 'rest') {
        playRestEndCue();
        if (runner.pendingAdvance?.sideSwitch) {
          const target = runner.pendingAdvance;
          runner.pendingAdvance = null;
          runner.restKind = null;
          runner.enterSideRight = true;
          runner.index = target.index;
          runner.setIndex = target.setIndex;
          runner.phase = 'work';
          // v1.70（问题238）：左右切换休息结束自动进右侧，延迟 1 秒再开始
          setupRunnerPhase(false, { startDelay: true });
          return;
        }
        applyPendingAdvance();
      }
    }
  }, 250);
}

// v1.52（问题177）：休息界面「剩余动作预览」。
// 纯展示浮层：只读取 runner 数据，不碰 timerHandle / runner.remaining，
// 因此休息倒计时照常走；倒计时到点离开 rest 阶段时由 setupRunnerPhase 自动关闭。
function openRemainingPreview() {
  if (!runner) return;
  closeRemainingPreview();
  const start = runner.pendingAdvance || { index: runner.index, setIndex: runner.setIndex + 1 };
  const rows = [];
  let totalSets = 0;
  (runner.items || []).forEach((it, idx) => {
    if (idx < start.index) return;
    const from = idx === start.index ? Math.max(1, Number(start.setIndex) || 1) : 1;
    if (from > it.sets) return;
    const count = it.sets - from + 1;
    totalSets += count;
    rows.push(`<div class="rp-row"><b>${escapeHtml(it.exercise?.name || '已删除动作')}</b><small>${count} 组${count < it.sets ? `（第 ${from}–${it.sets} 组）` : ''} · ${escapeHtml(itemWeightLabel(it))}</small></div>`);
  });
  const overlay = document.createElement('div');
  overlay.id = 'runnerRemainingPreview';
  overlay.className = 'runner-preview-overlay';
  overlay.innerHTML = `
    <div class="runner-preview-card">
      <h3>本课程剩余动作</h3>
      <p class="rp-summary">还剩 ${rows.length} 个动作 / ${totalSets} 组 · 休息照常倒计时，结束自动继续并关闭预览</p>
      <div class="rp-list">${rows.join('') || '<p class="muted">已经没有剩余动作了。</p>'}</div>
      <button type="button" class="primary-btn runner-preview-close" id="closeRemainingPreviewBtn">返回休息</button>
    </div>`;
  // v1.53（问题184）：训练界面是 <dialog showModal()，处于浏览器 top-layer；
  // 浮层必须挂进 dialog 内部才能盖住训练界面。挂 document.body 会被 dialog 遮挡，
  // 只有关掉 dialog（点×）后才露出来——这正是用户看到的现象。
  const runnerDialog = $('runnerDialog');
  (runnerDialog || document.body).appendChild(overlay);
  const closeBtn = $('closeRemainingPreviewBtn');
  if (closeBtn) closeBtn.onclick = closeRemainingPreview;
}

function closeRemainingPreview() {
  const el = $('runnerRemainingPreview');
  if (el) el.remove();
}

function renderRunner(opts = {}) {
  if (!runner) return;
  // v.52（问题177）：离开休息阶段时自动收起剩余动作预览（自然到点 / 跳过休息都会走这里）
  if (runner.phase !== 'rest') closeRemainingPreview();
  // v1.50：preserveVideo=true 时保留当前正在播放的 video 元素（准备→正式视频交接用），
  // 绝不撤销 blob URL、不重建 DOM，避免 iOS 自动播放失败与视频中断。
  const preserveVideo = opts.preserveVideo === true;
  const existingVideo = preserveVideo ? $('runnerVideo') : null;
  if (!runnerClockTimer) startRunnerClock();
  const item = currentRunnerItem();
  const exercise = item.exercise;
  // v1.54（问题190）：休息阶段显示「接下来要做」的动作名与要领，而不是刚做完的上一个动作。
  // 组间休息时 pendingAdvance 指向同一动作的下一组（名称相同，无影响）；
  // 动作间休息时指向 index+1 的下一动作，标题与要领随之切换。左右切换休息仍指向当前动作。
  const displayExercise = (runner.phase === 'rest' && runner.pendingAdvance)
    ? (runner.items[runner.pendingAdvance.index]?.exercise || exercise)
    : exercise;
  // v1.85（需求280）：进度条统一由 updateWorkProgressBar 按「组进度 + 组内节拍进度」细粒度推进，
  // 并用 dataset.workPct 做只前进保护。原来这里用「已完成整组数」粗粒度直接覆盖 style.width，
  // 和细粒度逻辑互相打架：细粒度推到高值后，一切换节拍段 renderRunner 又把它拉回粗粒度低值，
  // 下一拍再跳回高值——就是看到的进度条来回突变。
  updateWorkProgressBar();

  const isPureVideo = Boolean(exercise.pureVideo);
  let videoHtml = '';
  if (existingVideo) {
    // v1.65（问题220）：iOS 跨「不同」纯视频动作复用同一个 video 元素时，必须换成新动作的源；
    // 同动作多组（问题218）id 相同则不换源，保证连续播放不被 load() 打断。
    if (isPureVideo && String(existingVideo.dataset.exerciseId || '') !== String(exercise.id || '')) {
      let nextSrc = '';
      if (exercise.videoBlob) {
        if (runnerVideoObjectUrl) URL.revokeObjectURL(runnerVideoObjectUrl);
        runnerVideoObjectUrl = URL.createObjectURL(exercise.videoBlob);
        nextSrc = runnerVideoObjectUrl;
      } else if (exercise.videoUrl) {
        nextSrc = exercise.videoUrl;
      }
      if (nextSrc) {
        try { existingVideo.src = nextSrc; existingVideo.load(); } catch (_) {}
      }
      existingVideo.dataset.exerciseId = String(exercise.id || '');
      try { existingVideo.currentTime = 0; } catch (_) {}
    }
    // 保留旧 video：放占位符，innerHTML 之后原样插回（播放状态/缓冲全部保留）
    videoHtml = '<div id="runnerVideoSlot"></div>';
  } else {
    if (runnerVideoObjectUrl) {
      URL.revokeObjectURL(runnerVideoObjectUrl);
      runnerVideoObjectUrl = null;
    }
    let videoSrc = '';
    if (exercise.videoBlob) {
      runnerVideoObjectUrl = URL.createObjectURL(exercise.videoBlob);
      videoSrc = runnerVideoObjectUrl;
    } else if (exercise.videoUrl) {
      videoSrc = exercise.videoUrl;
    }
    // v1.45：纯视频在 prepare 与 video 阶段都先带 muted，保证 autoplay 在 iOS 能静音启动；
    // 进入 playing 后再由 setupRunnerPhase 取消静音，避免倒计时自然结束时自动播放被拒（问题161）。
    const pureVideoMuted = isPureVideo ? ' muted' : '';
    videoHtml = videoSrc
      ? isPureVideo
        // v1.52（问题182）：纯视频不显示原生控件（iOS 非全屏时那个点不动的三角形就是它）
        ? `<video id="runnerVideo" class="runner-video" data-exercise-id="${escapeHtml(String(exercise.id || ''))}" src="${escapeHtml(videoSrc)}" autoplay${pureVideoMuted} playsinline webkit-playsinline></video>`
        : `<video id="runnerVideo" class="runner-video" data-exercise-id="${escapeHtml(String(exercise.id || ''))}" src="${escapeHtml(videoSrc)}" autoplay loop muted playsinline webkit-playsinline controls></video>`
      : '';
  }

  const hasTempo = Array.isArray(exercise.tempoPhases) && exercise.tempoPhases.length > 0;
  const currentPhase = hasTempo ? exercise.tempoPhases[runner.tempoIndex] : null;
  const split = isSplitSide(exercise);
  // v2.01（需求305/306）：休息界面的侧别按「接下来要做的那一侧」算，
  // 不再沿用当前动作的 sideStage（否则左→右切换休息仍显示左侧、右侧练完休息仍挂着右侧）。
  const restSide = runnerRestSideLabel();
  const sideBadge = runner.phase === 'rest'
    ? (restSide ? `<span class="side-badge">${restSide}</span>` : '')
    : (split ? `<span class="side-badge">${runner.sideStage === 'right' ? '右侧' : '左侧'}</span>` : '');

  // 工作阶段（有节拍）：彩色圆内只放节拍描述汉字；倒计时与暂停/停止放到页面最下方
  let centerHtml = '';
  if (runner.phase === 'work' && currentPhase) {
    // v1.87（需求285）：与画中画浮窗共用 currentPhaseCircleColor，确保屏幕圆圈与浮窗颜色完全一致
    const color = currentPhaseCircleColor() || PHASE_COLOR.other;
    const descText = currentPhase.label || '跟练';
    centerHtml = `
      <div class="phase-circle" style="background:${color}">
        <div class="phase-circle-label">${escapeHtml(descText)}</div>
      </div>
    `;
  }

  let bannerHtml = '';
  if (runner.phase === 'prepare') {
    // v1.72（需求246）：起势准备黄色横幅在「先摆好姿势…」上方也显示次数/节拍，与休息绿框一致
    const nextSummary = restNextSetSummary();
    bannerHtml = `<div class="tempo-banner prep-mode"><div class="tempo-phase-title">调整初始姿势（准备缓冲）</div>${
      nextSummary ? `<div class="tempo-phase-nextset">${escapeHtml(nextSummary)}</div>` : ''
    }<div class="tempo-phase-sub">先摆好姿势，倒计时结束后自动开始</div></div>`;
  } else if (runner.phase === 'rest') {
    const isSwitch = runner.restKind === 'switch';
    const nextName = runner.pendingAdvance
      ? (runner.items[runner.pendingAdvance.index]?.exercise.name || '下一动作')
      : '下一组';
    const title = isSwitch
      ? '切换休息 · 准备做右侧'
      : `组间休息 · 下一项：${restSide || ''}${nextName}`;
    // v1.70（问题236）：在「放松呼吸」上方加一行下一组的次数/节拍
    // v1.71（需求240）：去掉「下一组：」前缀与冒号，直接显示「12次/组·下3停1撑1」
    const nextSummary = restNextSetSummary();
    bannerHtml = `<div class="tempo-banner rest-mode"><div class="tempo-phase-title">${escapeHtml(title)}</div>${
      nextSummary ? `<div class="tempo-phase-nextset">${escapeHtml(nextSummary)}</div>` : ''
    }<div class="tempo-phase-sub">放松呼吸，倒计时结束自动继续</div></div>`;
  } else if (runner.phase === 'video') {
    // v1.64（问题217）：纯视频横幅只留一句操作提示，字号适度放大，蓝色板块尺寸不变
    bannerHtml = `<div class="tempo-banner"><div class="tempo-phase-title video-tip-title">点击视频即可全屏播放</div></div>`;
  }

  // v1.53（问题185）：video 阶段不再渲染大号 ▶ 三角形（那个按不动的假播放按钮）。
  const numberDisplay = runner.phase === 'done'
    ? '✓'
    : (runner.phase === 'work' && runner.startDelayPending)
      ? '准备' // v1.70（问题237/238）：延迟启动的 1 秒内显示准备
      : (runner.phase === 'prepare' || runner.phase === 'rest')
        ? runner.remaining
        : (exercise.type === 'time' ? getTimedRemaining() : '开始');

  const defaultVal = item.target || exercise.defaultTarget?.target || 12;

  // 工作阶段有节拍：页面最下方 = 进度（小字）+ 大号倒计时 + 暂停/继续（黄）+ 停止（红）
  // v1.59（问题206/207）：计时型去掉重复的「剩余 X/Y 秒」进度行，只留中央圆圈节拍 + 下方一个大倒计时；
  // 计数型保留次数但改为 compact 小字（20px），不再与下方大倒计时重复、不再贴紧圆圈。
  let workBottomHtml = '';
  if (runner.phase === 'work' && currentPhase) {
    const isTimed = exercise.type === 'time';
    const sideText = split ? ` · ${runner.sideStage === 'right' ? '右侧' : '左侧'}` : '';
    const progressHtml = isTimed
      ? ''
      : `<div class="reps-progress compact">已完成 <b id="repsDone">${runner.completedRepsInSet}</b> / <b class="reps-total">${item.target || exercise.defaultTarget?.target || '—'}</b> 次${sideText}</div>`;
    workBottomHtml = `
      <div class="work-bottom">
        ${progressHtml}
        <div class="work-countdown-row">
          <button type="button" class="cd-side-btn cd-pause" id="workPauseBtn" title="暂停/继续">⏸</button>
          <div class="runner-number" id="runnerNumber">${runner.startDelayPending ? '准备' : (isTimed ? getTimedRemaining() : Math.max(0, runner.tempoSecLeft))}</div>
          <button type="button" class="cd-side-btn cd-stop" id="workStopBtn" title="结束训练">⏹</button>
        </div>
        <button type="button" class="give-up-btn" id="giveUpBtn">做不动了 · 休息</button>
      </div>
    `;
  }

  // 工作阶段：有节拍自动结算（无需手动输入）；无节拍才显示输入框和“完成本组”
  let workControlsHtml = '';
  if (runner.phase === 'work' && !hasTempo) {
    if (exercise.type === 'time' && !split) {
      // v1.59（问题206）：无节拍计时型不再显示「剩余 X/Y 秒」进度行（与上方大倒计时重复），
      // 只保留一个倒计时大数字，到 0 自动结算。
      workControlsHtml = '';
    } else {
      workControlsHtml = `
        <div class="runner-inputs">${
          split
            ? `<label>左侧次数<input id="actualLeft" type="number" min="0" max="9999" value="${defaultVal}" inputmode="numeric"></label><label>右侧次数<input id="actualRight" type="number" min="0" max="9999" value="${defaultVal}" inputmode="numeric"></label>`
            : `<label>${exercise.type === 'time' ? '完成时长（秒）' : '完成次数'}<input id="actualValue" type="number" min="0" max="9999" value="${defaultVal}" inputmode="numeric"></label><label>重量（kg）<input id="actualWeight" type="number" min="0" max="9999" step="0.5" value="${normalizeWeight(item.weight)}" inputmode="decimal"></label>`
        }</div>
        <div class="runner-controls"><button class="main" id="completeSetBtn">完成本组</button></div>
      `;
    }
  }

  // v2.03（需求314）：当前训练动作也显示重量（休息阶段由下一项预告里显示）
  const kickerWeight = runner.phase !== 'rest' ? ` <span class="runner-weight-tag">${escapeHtml(itemWeightLabel(item))}</span>` : '';
  $('runnerBody').innerHTML = `
    <div class="runner-kicker">动作 ${runner.index + 1} / ${runner.items.length} · ${isPureVideo ? `纯视频跟练 · 第 ${runner.setIndex} / ${item.sets} 组` : `第 ${runner.setIndex} / ${item.sets} 组`}${kickerWeight}</div>
    <h2>${sideBadge}${escapeHtml(displayExercise.name)}</h2>
    ${(displayExercise.notes || displayExercise.cue) ? `<p class="runner-cue">💡 ${escapeHtml(displayExercise.notes || displayExercise.cue)}</p>` : ''}
    ${videoHtml}
    ${bannerHtml}
    ${centerHtml}
    ${(!centerHtml && runner.phase !== 'video') ? `${
      // v1.59（问题206）：无节拍计时型把大倒计时包进呼吸节奏圈（缓慢缩放），只显示倒计时不数个数
      (runner.phase === 'work' && exercise.type === 'time')
        ? `<div class="breath-circle"><div class="runner-number" id="runnerNumber">${numberDisplay}</div><div class="breath-caption">跟随圆圈呼吸</div></div>`
        : `<div class="runner-label">${
            runner.phase === 'prepare' ? '起势准备倒计时'
              : runner.phase === 'rest' ? '休息剩余秒数'
                : runner.phase === 'done' ? '本次训练已全部完成'
                  : '完成本组后记录实际数据'
          }</div><div class="runner-number" id="runnerNumber">${numberDisplay}</div>${
            runner.phase === 'done'
              ? `<div class="plan-completion-count">本课程共完成 <b>${Math.max(1, Number(runner.planCompletedCount) || 1)}</b> 次</div>`
              : ''
          }`
    }` : ''}
    ${workControlsHtml}
    ${workBottomHtml}
    ${runner.phase === 'prepare'
      ? `<div class="runner-controls"><button class="alt" id="skipPrepareBtn">3秒倒计时</button></div>`
      : runner.phase === 'video'
        ? `<div class="runner-controls"><button class="alt" id="replayVideoBtn">重播视频</button><button class="alt" id="fullscreenVideoBtn">⛶ 全屏</button><button class="main" id="nextVideoBtn">下一个动作</button></div>`
          : runner.phase === 'rest'
            ? `<div class="runner-controls"><button class="alt" id="previewRemainingBtn">剩余动作</button><button class="alt" id="skipRestBtn">跳过休息</button><button class="main" id="pauseRestBtn">暂停计时</button></div>`
            : runner.phase === 'done'
              ? `<div class="runner-controls"><button class="alt" id="finishSessionBtn">保存并结束</button><button class="main" id="finishAndMoodBtn">完成并记录状态</button>${
                  isSingleTraining() ? '<button class="alt" id="oneMoreSetDoneBtn">加练一组</button>' : ''
                }</div>`
            : ''
    }
  `;

  // v1.50：把保留下来的 video 元素插回占位处（原元素，播放状态与缓冲不丢）
  if (existingVideo) {
    const slot = $('runnerVideoSlot');
    if (slot) slot.replaceWith(existingVideo);
    else $('runnerBody').appendChild(existingVideo);
  }

  // v1.46：顶部右上角喇叭改为打开音量设置（重播提示挪进音量面板）
  const cueBtn = $('runnerCueBtn');
  if (cueBtn) {
    cueBtn.title = '音量设置';
    cueBtn.setAttribute('aria-label', '音量设置');
    // v1.54（问题190）：休息阶段重播要领也用下一动作，与画面显示一致
    cueBtn.onclick = () => openVolumeDialog(() => speak(displayExercise.cue || displayExercise.notes || displayExercise.name, true, 'key'));
  }
  // v1.70（问题240）：安卓显示画中画按钮（一次绑定），iOS 隐藏
  const pipBtn = $('runnerPipBtn');
  if (pipBtn) {
    pipBtn.style.display = pipSupported() ? '' : 'none';
    if (!pipBtn.dataset.bound) {
      pipBtn.dataset.bound = '1';
      pipBtn.onclick = openTrainingPip;
    }
  }

  if (runner.phase === 'prepare') {
    $('skipPrepareBtn').onclick = () => {
      const curEx = currentRunnerItem()?.exercise;
      // v2.01（需求304）：第一次点「3秒倒计时」进入 3-2-1 缓冲，按钮变为「立即开始」且保持可点；
      // 再点一下立刻跳过倒计时，直接进入计时训练 / 视频。
      if (runner.prepareQuickStart === true) {
        stopRunnerTimer();
        runner.prepareQuickStart = false;
        runner.remaining = 0;
        if (!curEx?.pureVideo) videoEnterFromGesture = false;
        runner.phase = curEx?.pureVideo ? 'video' : 'work';
        setupRunnerPhase(false, { fromPrepareVideo: curEx?.pureVideo === true });
        return;
      }
      // v1.46：这是真实用户手势，进入视频时可以开声音并自动全屏
      videoEnterFromGesture = true;
      // v1.96（需求296）：点「立即开始」不再直接切训练，也不再有 1 秒「准备」停顿；
      // 快进到 4 秒缓冲，画面从 3 开始（3 多停 1 秒 → 2 → 1），归零即直接进入训练 / 视频。
      runner.prepareQuickStart = true;
      runner.remaining = 4;
      const numEl = $('runnerNumber');
      if (numEl) numEl.textContent = '3';
      const btn = $('skipPrepareBtn');
      if (btn) { btn.textContent = '立即开始'; btn.disabled = false; }
      startCountdownLoop('prepare');
    };
  } else if (runner.phase === 'work') {
    if ($('completeSetBtn')) $('completeSetBtn').onclick = completeSet;
    // v1.47：「做不动了」——按当前实际完成数记录本组，直接进组间休息
    if ($('giveUpBtn')) $('giveUpBtn').onclick = giveUpSet;
    // 底部大倒计时两侧的暂停/继续、停止按钮（顶部按钮已取消）
    if ($('workPauseBtn')) {
      $('workPauseBtn').textContent = runner.paused ? '▶' : '⏸';
      $('workPauseBtn').title = runner.paused ? '继续训练' : '暂停训练';
      $('workPauseBtn').onclick = () => {
        if (runner.paused) resumeRunner(); else pauseRunner();
        $('workPauseBtn').textContent = runner.paused ? '▶' : '⏸';
        $('workPauseBtn').title = runner.paused ? '继续训练' : '暂停训练';
      };
    }
    if ($('workStopBtn')) $('workStopBtn').onclick = () => {
      const doneSets = runner.session?.exercises?.length || 0;
      if (confirm(doneSets > 0 ? `确定结束本次训练吗？已完成的 ${doneSets} 组会保存。` : '确定结束本次训练吗？尚未完成任何组，本次不保存记录。')) {
        clearRunnerSnapshot();
        finishSession();
      }
    };
  } else if (runner.phase === 'video') {
    $('nextVideoBtn').onclick = () => advanceRunner();
    $('replayVideoBtn').onclick = () => {
      const video = $('runnerVideo');
      if (video) {
        // v1.53（问题183）：重播同样在真实手势里解锁静音，保证重播有声
        try {
          video.muted = false;
          video.removeAttribute('muted');
          video.volume = voiceSettings.videoVolume ?? 1;
        } catch (_) {}
        video.currentTime = 0;
        video.play().catch(() => {});
      }
    };
    // 「全屏」按钮：在用户点击的同步手势栈里请求视频全屏，成功率最高。
    // 只做视频元素全屏（沉浸铺满），不改动训练流程；安卓返回键可退出全屏。
    const fsBtn = $('fullscreenVideoBtn');
    if (fsBtn) fsBtn.onclick = () => {
      const video = $('runnerVideo');
      if (!video) return;
      // v1.53（问题183）：点全屏是真实手势，同步取消静音（含属性），确保全屏后有声。
      // 过去只做全屏不解锁静音，安卓上即使视频在播也没声音。
      try {
        video.muted = false;
        video.removeAttribute('muted');
        video.volume = voiceSettings.videoVolume ?? 1;
      } catch (_) {}
      enterVideoFullscreen(video);
    };
  } else if (runner.phase === 'rest') {
    // v1.52（问题177）：只弹出只读预览，不改动任何计时状态
    if ($('previewRemainingBtn')) $('previewRemainingBtn').onclick = openRemainingPreview;
    $('skipRestBtn').onclick = () => applyPendingAdvance();
    $('pauseRestBtn').onclick = () => {
      if (timerHandle) {
        stopRunnerTimer();
        $('pauseRestBtn').textContent = '继续计时';
      } else {
        $('pauseRestBtn').textContent = '暂停计时';
        startCountdownLoop('rest');
      }
    };
  } else if (runner.phase === 'done') {
    $('finishSessionBtn').onclick = () => finishSession(false);
    $('finishAndMoodBtn').onclick = () => finishSession(true);
    // v1.71（需求241/243）：单动作训练结束界面「加练一组」——弹窗选立即开始或休息 N 秒
    if ($('oneMoreSetDoneBtn')) $('oneMoreSetDoneBtn').onclick = openOneMoreSetDialog;
  }

  // 暂停态：加遮罩提示，避免误以为卡住
  const bodyEl = $('runnerBody');
  if (bodyEl) {
    bodyEl.classList.toggle('is-paused', Boolean(runner.paused));
    const oldMask = bodyEl.querySelector('.runner-paused-mask');
    if (oldMask) oldMask.remove();
    if (runner.paused) {
      const mask = document.createElement('div');
      mask.className = 'runner-paused-mask';
      mask.innerHTML = `<div class="rpm-card" id="rpmResumeCard" title="点击继续训练"><div class="rpm-icon">▶</div><b>点击继续训练</b><p>点击此图标或底部 ▶ 均可继续</p></div>`;
      // 必须先插入 DOM 再绑定事件；否则 getElementById 取不到，点击会毫无反应
      bodyEl.insertBefore(mask, bodyEl.firstChild);
      const card = mask.querySelector('#rpmResumeCard');
      if (card) card.onclick = () => { if (runner && runner.paused) resumeRunner(); };
    }
  }
}

// 自动结算本组：用节拍累计的次数作为实际次数，无需手动输入
function autoCompleteSet() {
  if (!runner) return;
  const item = currentRunnerItem();
  const exercise = item.exercise;
  const split = isSplitSide(exercise);
  const target = item.target || exercise.defaultTarget?.target || runner.completedRepsInSet;

  const left = split ? (runner.leftDone ?? target) : null;
  const right = split ? (runner.rightDone ?? target) : null;
  const actual = split ? null : (exercise.type === 'time' ? Math.max(0, runner.elapsedSec || 0) : runner.completedRepsInSet || target);
  // v2.03（需求311/313）：记录本次课程项设定的重量（kg，0=自重），左右侧动作同样记录
  const weight = normalizeWeight(item.weight);

  recordSet(exercise, {
    reps: exercise.type === 'time' || split ? null : actual,
    leftReps: left,
    rightReps: right,
    durationSeconds: exercise.type === 'time' && !split ? actual : null,
    weightKg: weight
  });

  runner.leftDone = null;
  runner.rightDone = null;
  advanceAfterSet();
}

// v1.47：「做不动了」——放弃剩余次数，按当前实际完成数记录本组并直接进入休息
function giveUpSet() {
  if (!runner) return;
  stopRunnerTimer();
  const item = currentRunnerItem();
  const exercise = item.exercise;
  const split = isSplitSide(exercise);
  const isTimed = exercise.type === 'time';
  let doneValue = isTimed ? Math.max(0, runner.elapsedSec || 0) : Math.max(0, runner.completedRepsInSet || 0);
  // 左右侧：当前正在做的一侧用实际完成数，已完成的一侧沿用已记录值
  const left = split ? (runner.sideStage === 'left' ? doneValue : (runner.leftDone ?? doneValue)) : null;
  const right = split ? (runner.sideStage === 'right' ? doneValue : (runner.rightDone ?? 0)) : null;
  // v1.59（问题203）：左右侧动作「做不动了」应先换侧，而不是直接进下一组。
  // 左侧力竭：记下左侧实际完成数 → 走切换休息 → 右侧继续；右侧力竭才真正结算进下一组。
  if (split && runner.sideStage === 'left') {
    runner.leftDone = doneValue;
    if (!isTimed) speak(String(doneValue), true, 'count');
    beginSideSwitch();
    return;
  }
  // 做不动了：记录真实做过的数量（可能为 0），不补目标值
  recordSet(exercise, {
    reps: exercise.type === 'time' || split ? null : doneValue,
    leftReps: left,
    rightReps: right,
    durationSeconds: exercise.type === 'time' ? doneValue : null,
    weightKg: normalizeWeight(item.weight), // v2.03（需求311）：本动作设定的重量
    gaveUp: true
  });
  runner.leftDone = null;
  runner.rightDone = null;
  advanceAfterSet();
}

// 手动“完成本组”（无节拍动作使用）
function completeSet() {
  stopRunnerTimer();
  const item = currentRunnerItem();
  const exercise = item.exercise;
  const isSide = isSplitSide(exercise);
  const actual = isSide ? null : clampInt($('actualValue')?.value, 0, 9999, 0);
  const left = isSide ? clampInt($('actualLeft')?.value, 0, 9999, 0) : null;
  const right = isSide ? clampInt($('actualRight')?.value, 0, 9999, 0) : null;
  // v2.03（需求311）：左右侧无重量输入框，沿用课程项重量；其余取输入框（默认已带课程项重量）
  const weight = isSide ? normalizeWeight(item.weight) : normalizeWeight($('actualWeight')?.value);

  if (isSide ? (left <= 0 && right <= 0) : (actual <= 0)) {
    showToast('请输入本组实际完成数据');
    if (Array.isArray(exercise.tempoPhases) && exercise.tempoPhases.length) {
      startTempoPhase(runner.tempoIndex || 0);
    }
    return;
  }

  recordSet(exercise, {
    reps: exercise.type === 'time' || isSide ? null : actual,
    leftReps: left,
    rightReps: right,
    durationSeconds: exercise.type === 'time' ? actual : null,
    weightKg: weight
  });
  advanceAfterSet();
}

function recordSet(exercise, payload) {
  let exerciseRecord = runner.session.exercises.find(e => e.exerciseId === exercise.id);
  if (!exerciseRecord) {
    exerciseRecord = { exerciseId: exercise.id, name: exercise.name, type: exercise.type, sets: [] };
    runner.session.exercises.push(exerciseRecord);
  }
  exerciseRecord.sets.push({ setNumber: runner.setIndex, ...payload, completedAt: nowIso() });
}

// 纯视频动作没有“完成本组”按钮，推进到下一动作前补记一组统计（防重复）
function recordPureVideoSetIfNeeded() {
  if (!runner || !runner.session) return;
  const item = currentRunnerItem();
  if (!item || !item.exercise.pureVideo) return;
  if (!Array.isArray(runner._recordedVideoKeys)) runner._recordedVideoKeys = [];
  const key = `${runner.index}-${runner.setIndex}`;
  if (runner._recordedVideoKeys.includes(key)) return;
  runner._recordedVideoKeys.push(key);

  const videoEl = $('runnerVideo');
  const actualSec = videoEl && Number(videoEl.duration) > 0 ? Math.round(videoEl.duration) : null;
  const vs = item.exercise.videoStats || {};
  recordSet(item.exercise, {
    reps: null,
    leftReps: null,
    rightReps: null,
    durationSeconds: actualSec ?? clampInt(vs.durationSeconds, 1, 7200, 300),
    plannedSets: clampInt(vs.sets, 1, 20, 1), // v1.59（问题201）：纯视频默认组数 1
    weightMode: vs.weightMode || 'self',
    weightKg: vs.weightMode === 'weighted' ? Math.max(0, Number(vs.weightKg) || 0) : 0,
    videoNote: vs.note || ''
  });
}

// 本组结束后：同动作还有组 → 自动组间休息；否则进入下一动作（动作间也会休息）
function advanceAfterSet() {
  const item = currentRunnerItem();
  // v1.45：纯视频走组间休息分支时不经过 advanceRunner，需先补记本组，避免漏记
  recordPureVideoSetIfNeeded();
  if (runner.setIndex < item.sets && item.restSeconds > 0) {
    beginRest({ index: runner.index, setIndex: runner.setIndex + 1 });
  } else {
    advanceRunner();
  }
}

function getNextStep() {
  const item = currentRunnerItem();
  // v1.45：纯视频也按课程组数推进（原 !pureVideo 条件导致组数被忽略，问题162）
  if (runner.setIndex < item.sets) {
    return { index: runner.index, setIndex: runner.setIndex + 1 };
  }
  if (runner.index < runner.items.length - 1) {
    return { index: runner.index + 1, setIndex: 1 };
  }
  return null;
}

function beginRest(target) {
  stopRunnerTimer();
  if (!runner.restKind) runner.restKind = 'set';
  runner.pendingAdvance = target;
  runner.phase = 'rest';
  // v1.64（问题218）：同一纯视频动作的组间休息保留 video 元素，避免 iOS 重建后第 2 组不自动播
  // v1.65（问题220）：iOS 上「不同纯视频动作之间」的休息同样保留 video 元素——
  // 旧代码在动作间休息时重建了 video，导致 iOS 上下一个视频的起势准备与正式阶段卡住不播。
  const curEx = currentRunnerItem()?.exercise;
  const nextEx = runner.items[target?.index]?.exercise;
  const reuseVideo = isIOSDevice()
    ? Boolean(curEx?.pureVideo && nextEx?.pureVideo)
    : (Boolean(curEx?.pureVideo) && target?.index === runner.index);
  setupRunnerPhase(false, { reuseVideo });
}

// 休息结束（或手动跳过）后继续：左右切换 → 右侧训练；否则按目标推进
function applyPendingAdvance() {
  const target = runner.pendingAdvance;
  runner.pendingAdvance = null;
  runner.restKind = null;

  if (target?.sideSwitch) {
    runner.enterSideRight = true;
    runner.index = target.index;
    runner.setIndex = target.setIndex;
    runner.phase = 'work';
    // v1.70（问题238）：跳过左右切换休息后进右侧 work，延迟 1 秒再开始
    setupRunnerPhase(false, { startDelay: true });
    return;
  }
  if (target) {
    const wasPureVideo = Boolean(currentRunnerItem()?.exercise?.pureVideo);
    const nextEx = runner.items[target.index].exercise;
    const sameVideoAction = wasPureVideo && target.index === runner.index;
    runner.index = target.index;
    runner.setIndex = target.setIndex;
    const prep = clampInt(nextEx.prepSeconds, 0, 30, nextEx.pureVideo ? 10 : 5);
    runner.phase = prep > 0 ? 'prepare' : (nextEx.pureVideo ? 'video' : 'work');
    runner.remaining = prep > 0 ? prep : 0;
    // v1.64（问题218）：同一纯视频动作进入下一组时，复用休息阶段保留的 video
    // v1.65（问题220）：iOS 上「不同纯视频动作之间」也复用，避免重建导致下一视频卡住
    const reuseVideo = isIOSDevice()
      ? (wasPureVideo && Boolean(nextEx?.pureVideo))
      : sameVideoAction;
    setupRunnerPhase(false, { reuseVideo });
  } else {
    advanceRunner();
  }
}

function advanceRunner() {
  recordPureVideoSetIfNeeded();
  stopRunnerTimer();
  const next = getNextStep();
  if (!next) {
    runner.phase = 'done';
    setupRunnerPhase(false);
    return;
  }

  const currentItem = currentRunnerItem();
  const nextExercise = runner.items[next.index].exercise;
  const isNewAction = next.index !== runner.index;

  // v1.64（问题219）：动作之间也加组间休息——纯视频动作同样生效。
  // 旧代码排除了 pureVideo，导致「同一视频动作添加两次、各 1 组」时休息被跳过。
  if (isNewAction && currentItem.restSeconds > 0) {
    beginRest(next);
    return;
  }

  // v1.64（问题218）：同一纯视频动作无休息直接进下一组时，也复用同一个 video
  // v1.65（问题220）：iOS 上「不同纯视频动作之间」同样复用，避免重建导致下一视频卡住
  const reuseVideo = isIOSDevice()
    ? Boolean(currentItem.exercise?.pureVideo && nextExercise?.pureVideo)
    : (Boolean(currentItem.exercise?.pureVideo) && next.index === runner.index);
  runner.index = next.index;
  runner.setIndex = next.setIndex;
  const prep = clampInt(nextExercise.prepSeconds, 0, 30, nextExercise.pureVideo ? 10 : 5);
  runner.phase = prep > 0 ? 'prepare' : (nextExercise.pureVideo ? 'video' : 'work');
  runner.remaining = prep > 0 ? prep : 0;
  setupRunnerPhase(false, { reuseVideo });
}

// v1.71（需求241/243）：单动作训练「加练一组」只在结束界面出现（休息界面已移除按钮）。
// 只改本次 runner，不写课程库；组数在这里 +1，且直接进入新增的最后一组，不会跳组。
function startExtraSet(waitSeconds) {
  if (!isSingleTraining()) return;
  const item = runner.items[0];
  if (!item) return;
  const ex = item.exercise;
  // v1.71（需求241）：先加一组，setIndex 指向这个新增的最后一组（1-based 显示）
  item.sets = (Number(item.sets) || 1) + 1;
  runner.setIndex = item.sets; // 新增的这一组
  const prep = clampInt(ex.prepSeconds, 0, 30, ex.pureVideo ? 10 : 5);
  const wait = Math.max(0, Math.round(Number(waitSeconds) || 0));
  if (wait > 0) {
    runner.restKind = 'set';
    runner.pendingAdvance = { index: 0, setIndex: item.sets };
    runner.phase = 'rest';
    runner.remaining = wait;
    setupRunnerPhase(false);
  } else {
    runner.pendingAdvance = null;
    runner.restKind = null;
    runner.phase = prep > 0 ? 'prepare' : (ex.pureVideo ? 'video' : 'work');
    runner.remaining = prep > 0 ? prep : 0;
    setupRunnerPhase(false);
  }
}

// 结束界面「加练一组」弹窗：手动填休息秒数，0/空=立即开始。
function openOneMoreSetDialog() {
  if (!isSingleTraining()) return;
  const input = $('oneMoreRestSec');
  if (input) input.value = '30';
  const startBtn = $('oneMoreStartBtn');
  if (startBtn) {
    startBtn.onclick = () => {
      const sec = $('oneMoreRestSec') ? $('oneMoreRestSec').value : 0;
      closeDialog('oneMoreSetDialog');
      startExtraSet(sec);
    };
  }
  openDialog('oneMoreSetDialog');
}

function stopRunnerTimer() {
  cancelStartDelay(); // v1.70（问题237/238）：延迟句柄与计时器一起清理
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}

async function finishSession(openMood = false) {
  if (!runner) return;
  closeRemainingPreview(); // v1.52（问题177）
  stopRunnerTimer();
  stopRunnerClock();
  clearRunnerSnapshot();
  hideResumeFloat();
  stopAllVideos();
  closeTrainingPip(); // v1.70（问题240）：训练结束关闭画中画
  cancelSpeech();
  await releaseWakeLock();
  // v1.90（需求290）：锻炼时长按有效时间（运动+休息，暂停不计）保存，不再用墙钟时间差
  settleActiveClock();
  const ended = Date.now();
  runner.session.endedAt = new Date(ended).toISOString();
  runner.session.durationSeconds = Math.max(0, Math.round(getActiveElapsedMs(runner) / 1000));
  runner.session.activeDurationMs = Math.round(getActiveElapsedMs(runner));
  const finishedSessionId = runner.session.id;
  const finishedSession = runner.session;
  await put('sessions', finishedSession);
  // v1.60（问题210）：训练完成自动反写课表（真实课程、非单动作），按开始时间判定时段追加到对应格子
  await autoWriteSessionToWeekly(finishedSession);
  runner = null;
  closeDialog('runnerDialog');
  await renderHome();
  if (currentPage === 'history') await renderHistory();
  if (openMood) {
    await openMoodDialog(finishedSessionId);
    showToast('训练已保存，记录一下状态吧');
  } else {
    showToast('训练记录已保存');
  }
}

function closeRunner() {
  stopRunnerClock();
  closeRemainingPreview(); // v1.53（问题184）：退出训练时收起剩余动作预览，避免残留
  if (!runner) {
    stopAllVideos();
    cancelSpeech();
    closeDialog('runnerDialog');
    return;
  }
  if (runner.phase === 'done') {
    stopAllVideos();
    cancelSpeech();
    closeDialog('runnerDialog');
    return;
  }
  // 退出时保存进度快照，并显示续练浮窗（同一会话内可随时继续）
  settleActiveClock(); // v1.90（需求290）：退出前结算有效时间，暂停段不计入
  runner.paused = true;
  stopRunnerTimer();
  const video = $('runnerVideo');
  if (video && typeof video.pause === 'function') video.pause();
  saveRunnerSnapshot();
  stopAllVideos();
  closeTrainingPip(); // v1.70（问题240）：退出训练关闭画中画
  cancelSpeech();
  releaseWakeLock();
  runner = null;
  closeDialog('runnerDialog');
  showResumeFloat();
  showToast('训练已退出，点右下浮窗可继续');
}

// 历史与备份
// v1.56（问题195）：训练历史默认只显示 10 条，点「加载更多」每次追加 10 条。
// 统计数据仍按全部记录计算；切换页面/刷新后重新从 10 条开始。
const HISTORY_PAGE_SIZE = 10;
let historyVisibleCount = HISTORY_PAGE_SIZE;
let historyAllSessions = [];
let historyMoodMap = null;

async function renderHistory() {
  const sessions = (await getAll('sessions')).sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  const moodMap = await buildSessionMoodMap();
  historyAllSessions = sessions;
  historyMoodMap = moodMap;
  historyVisibleCount = HISTORY_PAGE_SIZE;
  $('historyTotal').textContent = sessions.length;
  $('historyMinutes').textContent = Math.round(sessions.reduce((sum, s) => sum + (s.durationSeconds || 0), 0) / 60);
  renderHistoryList();
}

function renderHistoryList() {
  const shown = historyAllSessions.slice(0, historyVisibleCount);
  $('historyList').innerHTML = shown.length
    ? shown.map(s => sessionCardHtml(s, historyMoodMap)).join('')
    : '<div class="list-card empty-state">还没有训练记录。</div>';
  const remain = Math.max(0, historyAllSessions.length - shown.length);
  const moreWrap = $('historyMoreWrap');
  if (moreWrap) moreWrap.classList.toggle('hidden', remain === 0);
  const remainEl = $('historyRemainCount');
  if (remainEl) remainEl.textContent = remain;
  const moreBtn = $('historyLoadMoreBtn');
  if (moreBtn) moreBtn.onclick = () => {
    historyVisibleCount += HISTORY_PAGE_SIZE;
    renderHistoryList();
  };
}

// v1.94（需求292）：仅「手动打卡」记录可修改归属日期；FitLog 训练记录的时间不可改
let activeSessionDateId = null;
async function openSessionDateDialog(id) {
  const s = (await getAll('sessions')).find(x => x.id === id);
  if (!s) return;
  if (s.kind !== 'checkin') { showToast('FitLog 训练记录的时间不可修改'); return; }
  activeSessionDateId = id;
  const input = $('sessionDateInput');
  if (input) input.value = sessionLocalDate(s) || isoDateLocal(new Date(s.startedAt));
  openDialog('sessionDateDialog');
}
async function saveSessionDate() {
  if (!activeSessionDateId) return;
  const val = ($('sessionDateInput')?.value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) { showToast('请选择正确的日期'); return; }
  const sessions = await getAll('sessions');
  const s = sessions.find(x => x.id === activeSessionDateId);
  if (!s) { closeDialog('sessionDateDialog'); activeSessionDateId = null; return; }
  if (s.kind !== 'checkin') {
    closeDialog('sessionDateDialog'); activeSessionDateId = null;
    showToast('FitLog 训练记录的时间不可修改');
    return;
  }
  // v1.94（需求292）：打卡记录改日期时同步 startedAt 的日期部分（保留原时分秒），
  // 让历史卡片显示时间、排序与课表打勾三处一致；FitLog 训练记录不受影响。
  const old = new Date(s.startedAt);
  const clock = isNaN(old.getTime()) ? '00:00:00'
    : `${String(old.getHours()).padStart(2, '0')}:${String(old.getMinutes()).padStart(2, '0')}:${String(old.getSeconds()).padStart(2, '0')}`;
  await put('sessions', { ...s, localDate: val, startedAt: `${val}T${clock}` });
  closeDialog('sessionDateDialog');
  activeSessionDateId = null;
  showToast('打卡日期已改为 ' + val);
  await refreshCurrentPage();
}

async function showSessionDetail(id) {
  const s = (await getAll('sessions')).find(x => x.id === id);
  if (!s) return;
  activeDetailExerciseId = null;
  $('detailTabs').classList.add('hidden');
  $('detailTitle').textContent = s.planName || '训练详情';

  if (s.kind === 'checkin') {
    const c = s.checkin || {};
    const body = s.checkinType === 'run'
      ? `时间：${fmtPlainNum(c.minutes ?? Math.round((s.durationSeconds || 0) / 60))} 分钟<br>距离：${fmtPlainNum(c.distanceKm)} 公里<br>平均心率：${fmtPlainNum(c.heartRate)} 次/分<br>身高：${fmtBodyNum(c.height)} cm<br>体重：${fmtBodyNum(c.weight)} kg`
      : `运动名称：${escapeHtml(c.name || s.planName || '')}<br>组数：${fmtPlainNum(c.sets)}<br>每组次数：${fmtPlainNum(c.reps)}<br>时长：${fmtPlainNum(c.minutes ?? Math.round((s.durationSeconds || 0) / 60))} 分钟<br>重量：${escapeHtml(weightLabel(c.weightKg))}<br>备注：${escapeHtml(c.note || '无')}`;
    $('detailContent').innerHTML = `<div class="detail-line"><b>${escapeHtml(dateLabel(s.startedAt))} · 运动打卡</b><br>${body}</div>${checkinImagesHtml(s.images)}`;
    openDialog('detailDialog');
    return;
  }

  const lines = (s.exercises || []).map(e => `<div class="detail-line"><b>${escapeHtml(e.name)}</b><br>${(e.sets || []).map(set => {
    let desc;
    if (set.videoNote != null || set.weightMode != null) {
      desc = `视频 ${fmtPlainNum(set.durationSeconds)}秒 · ${fmtPlainNum(set.plannedSets)}组 · ${set.weightMode === 'weighted' ? `负重 ${fmtPlainNum(set.weightKg)}kg` : '自重'}${set.videoNote ? ` · ${escapeHtml(set.videoNote)}` : ''}`;
    } else {
      desc = set.leftReps != null ? `左${set.leftReps}次 / 右${set.rightReps}次` : set.reps != null ? `${set.reps}次` : `${set.durationSeconds}秒`;
      // v2.03（需求312）：每组也显示重量，0 显示「自重」
      desc += ` · ${weightLabel(set.weightKg)}`;
    }
    return `第${set.setNumber}组：${desc}`;
  }).join('<br>')}</div>`).join('');
  $('detailContent').innerHTML = `<div class="detail-line">${escapeHtml(dateLabel(s.startedAt))}<br>训练时长：${Math.round((s.durationSeconds || 0) / 60)}分钟</div>${lines || '<p>没有详细动作数据</p>'}`;
  openDialog('detailDialog');
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  // v1.100（需求304）：Android WebView 下载可能慢于 1.5 秒，延后释放链接与移除节点，避免第二次保存失败
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 10000);
}

// v2.04（需求315）：完整备份文件名按本地日期+时分，同一分钟重复导出自动加序号；
// 不再用 UTC 日期（东八区早上 8 点前会写成昨天），也不会同一天重名互相顶掉。
function nextBackupFilename(now = new Date()) {
  const stamp = `${isoDateLocal(now)}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  try {
    const prev = JSON.parse(sessionStorage.getItem('fitlogBackupSeq') || 'null');
    const seq = prev && prev.stamp === stamp ? (Number(prev.n) || 0) + 1 : 1;
    sessionStorage.setItem('fitlogBackupSeq', JSON.stringify({ stamp, n: seq }));
    return seq === 1 ? `fitlog-backup-${stamp}.json` : `fitlog-backup-${stamp}_${seq}.json`;
  } catch (_) {
    return `fitlog-backup-${stamp}_${Date.now() % 100000}.json`;
  }
}

// v2.04（需求315）：备份生成后先在应用内弹窗确认，再由用户点按钮时的同步手势里触发分享 / 下载。
// 原实现是在 await 读取 IndexedDB 之后直接 a.click()，手势已过期，Android 浏览器 / PWA 会静默拦截下载，
// 页面却照样提示「已导出到下载文件夹」。
let backupExportState = null;

function markBackupDone() {
  try { localStorage.setItem(LAST_BACKUP_KEY, String(Date.now())); } catch (_) {}
}

async function exportJson() {
  try {
    const exercises = (await getAll('exercises')).map(e => {
      const copy = { ...e };
      delete copy.videoBlob; // 跳过本地大视频 Blob，保证备份体积小且稳定
      return copy;
    });
    const backup = {
      app: 'FitLog',
      version: 4,
      exportedAt: nowIso(),
      categories: await getCategories(),
      exercises,
      plans: await getAll('plans'),
      sessions: await getAll('sessions'),
      bodyStats: await getAll('bodyStats'),
      moodNotes: await getAll('moodNotes'),
      weeklySchedule: await getWeeklySchedule(),
      shortcuts: await getShortcuts()
    };
    const text = JSON.stringify(backup, null, 2);
    const blob = new Blob([text], { type: 'application/json' });
    const filename = nextBackupFilename();
    backupExportState = { filename, text, blob };
    const sizeKB = Math.max(1, Math.round(blob.size / 1024));
    const meta = $('backupExportMeta');
    if (meta) {
      meta.innerHTML = `<b>${escapeHtml(filename)}</b><span>${backup.exercises.length} 个动作 · ${backup.plans.length} 门课程 · ${backup.sessions.length} 条训练记录 · 约 ${sizeKB} KB</span>`;
    }
    openDialog('backupExportDialog');
  } catch (e) {
    showToast('备份生成失败：' + (e?.message || '请重试'));
  }
}

// 走系统分享面板把 .json 文件递出去（可「保存到文件」、存云盘或发到聊天工具）。
// 必须在点击事件里同步调用 navigator.share，中间不能有 await，否则同样会失去手势。
// v2.05（需求318）：捕获同步抛错；失败提示带上错误名（NotAllowedError / DataError 等）便于定位；
// 只有分享真正成功才记为「已备份」（原来一调用就记，失败也会误记）。
// v2.07（需求318 续）：按钮改名「分享」；文件分享只传 files，不再带 title（部分安卓实现 files+title 会被拒）；
// 文件分享被拒时再自动试一次纯文本分享（备份内容本身就是 JSON 文本），都不行才提示用「下载」或复制。
function shareBackupFile(cur) {
  if (!cur) return false;
  let file = null;
  try {
    // Android Web Share 对 application/json 兼容性差，与 CSV 一样按 text/plain 构造 File，文件名仍保持 .json
    file = typeof File === 'function' ? new File([cur.blob], cur.filename, { type: 'text/plain' }) : null;
  } catch (_) { file = null; }
  let canFiles = false;
  if (file && navigator.share && typeof navigator.canShare === 'function') {
    try { canFiles = navigator.canShare({ files: [file] }); } catch (_) { canFiles = false; }
  }
  if (!canFiles) return false;
  const failToast = errName => showToast('系统分享未成功' + (errName ? '（' + errName + '）' : '') + '，请点「下载」或「复制备份内容」');
  const fallbackTextShare = errName => {
    try {
      const pText = navigator.share({ text: cur.text || '' });
      pText.then(() => {
        markBackupDone();
        showToast('文件分享被拒，已改用文本方式调起系统分享');
      }).catch(err2 => {
        if (err2 && err2.name === 'AbortError') { showToast('已取消分享'); return; }
        failToast(err2 && err2.name ? err2.name : errName);
      });
    } catch (err2) {
      failToast(errName || (err2 && err2.name));
    }
  };
  let p;
  try {
    p = navigator.share({ files: [file] });
  } catch (err) {
    fallbackTextShare(err && err.name);
    return true;
  }
  p.then(() => {
    markBackupDone();
    showToast('已调起系统分享');
  }).catch(err => {
    if (err && err.name === 'AbortError') { showToast('已取消分享'); return; }
    fallbackTextShare(err && err.name);
  });
  return true;
}

// 备份提醒：用过 N 天且未备份才提示（备份文件保存在浏览器下载文件夹）
// 计时起点：备份过=上次备份时间；没备份过=首次使用时间（避免首次打开就提示）
function checkBackupReminder(force = false) {
  let last = 0;
  try { last = Number(localStorage.getItem(LAST_BACKUP_KEY)) || 0; } catch (_) {}
  let firstLaunch = 0;
  try { firstLaunch = Number(localStorage.getItem(FIRST_LAUNCH_KEY)) || 0; } catch (_) {}
  // 起点：上次备份时间 → 首次使用时间 → 当前时间（全都缺失时视为刚开始，不提示）
  const base = last || firstLaunch || Date.now();
  const elapsedDays = (Date.now() - base) / 86400000;
  if (!force && elapsedDays < BACKUP_REMIND_DAYS) return;
  const textEl = $('backupReminderText');
  if (textEl) {
    if (!last) textEl.textContent = '你已使用一段时间还没有备份过数据。导出 JSON 备份会保存在手机的下载文件夹，建议现在备份一次。';
    else textEl.textContent = `距离上次备份已经 ${Math.floor(elapsedDays)} 天了。导出 JSON 备份会保存在手机的下载文件夹，建议现在备份一次。`;
  }
  openDialog('backupReminderDialog');
}

/* ===== 训练明细 CSV：同一次训练的同一动作只占一行 ===== */
const TRAINING_CSV_HEADER = ['训练日期', '课程', '动作类别', '动作', '组数', '总次数', '左侧次数', '右侧次数', '总时长秒', '重量kg', '分组明细', '备注', '身高cm', '体重kg', '截图'];

function csvCell(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function csvSerialize(rows, withBom = false) {
  const text = rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  return (withBom ? '\uFEFF' : '') + text;
}

function setDetailText(set) {
  let text;
  if (set.videoNote != null || set.weightMode != null) {
    const parts = [`视频 ${set.durationSeconds ?? 0}秒`, `${set.plannedSets ?? 1}组`, set.weightMode === 'weighted' ? `负重 ${set.weightKg ?? 0}kg` : '自重'];
    if (set.videoNote) parts.push(String(set.videoNote));
    text = `第${set.setNumber}组 ${parts.join(' · ')}`;
  } else if (set.leftReps != null) {
    text = `第${set.setNumber}组 左${set.leftReps}次/右${set.rightReps ?? 0}次`;
  } else if (set.reps != null) {
    text = `第${set.setNumber}组 ${set.reps}次`;
  } else {
    text = `第${set.setNumber}组 ${set.durationSeconds ?? 0}秒`;
  }
  // v2.03（需求313）：导出分组明细里带上每组重量（0 显示「自重」）
  if (set.videoNote == null && set.weightMode == null) text += ` · ${weightLabel(set.weightKg)}`;
  // v1.67（问题232）：「做不动了」跳过休息的组，在运动记录里明确标出来
  return set.gaveUp ? `${text}（做不动了）` : text;
}

// 返回二维数组：一次训练 + 一个动作 = 一行，各组数据汇总到列里
function buildTrainingCsvRows(sessions, body = null, moods = []) {
  const rows = [TRAINING_CSV_HEADER.slice()];
  const currentHeight = body?.height ?? '';
  const currentWeight = body?.weight ?? '';
  const sorted = [...sessions].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));

  // v1.79（需求271）：心情按 sessionId 归到对应课程后面；无关联（独立心情）的留到末尾
  const moodList = [...moods].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const moodBySession = new Map();
  const orphanMoods = [];
  moodList.forEach(m => {
    if (m.sessionId) {
      if (!moodBySession.has(m.sessionId)) moodBySession.set(m.sessionId, []);
      moodBySession.get(m.sessionId).push(m);
    } else orphanMoods.push(m);
  });
  const pushMoodRow = m => rows.push([
    dateLabel(m.createdAt), '心情记录', '心情/状态', '心情记录',
    '', '', '', '', '', '', '', m.content || '', '', '', ''
  ]);
  const pushMoodsFor = sid => (moodBySession.get(sid) || []).forEach(pushMoodRow);

  sorted.forEach(s => {
    const date = dateLabel(s.startedAt);
    const planName = s.planName || (s.kind === 'checkin' ? '运动打卡' : '自由训练');

    if (s.kind === 'checkin') {
      const c = s.checkin || {};
      const isRun = s.checkinType === 'run';
      const name = isRun ? '跑步打卡' : (c.name || '运动打卡');
      const detail = isRun
        ? `距离 ${fmtPlainNum(c.distanceKm)}公里 · 平均心率 ${fmtPlainNum(c.heartRate)}次/分`
        : (c.note || '自定义运动打卡');
      rows.push([
        date, planName, isRun ? '跑步打卡' : '运动打卡', name,
        isRun ? 1 : (c.sets ?? ''), isRun ? '' : (c.reps ?? ''), '', '',
        c.minutes != null ? Math.round(Number(c.minutes) * 60) : Math.round(s.durationSeconds || 0),
        isRun ? '' : (c.weightKg ?? ''), '', detail,
        c.height ?? currentHeight, c.weight ?? currentWeight,
        (s.images || []).length ? `截图${s.images.length}张（见同时导出的图片文件）` : ''
      ]);
      pushMoodsFor(s.id); // v1.79：紧跟本次打卡的心情记录
      return;
    }

    const grouped = new Map();
    (s.exercises || []).forEach(e => {
      const key = `${e.exerciseId || ''}|${e.name || ''}`;
      if (!grouped.has(key)) grouped.set(key, { name: e.name || '', type: e.type, sets: [] });
      grouped.get(key).sets.push(...(e.sets || []));
    });

    grouped.forEach(e => {
      const sets = e.sets || [];
      const sum = key => sets.reduce((total, set) => total + (Number(set[key]) || 0), 0);
      const weights = [...new Set(sets.map(set => Number(set.weightKg) || 0).filter(Boolean))];
      const notes = sets.map(set => set.videoNote).filter(Boolean);
      const kind = sets.some(set => set.videoNote != null || set.weightMode != null) ? '纯视频跟练' : typeLabel(e.type);
      rows.push([
        date, planName, kind, e.name, sets.length,
        sum('reps') || '', sum('leftReps') || '', sum('rightReps') || '',
        sum('durationSeconds') || '', weights.join(' / ') || (sets.length ? '自重' : ''),
        sets.map(setDetailText).join('；'), notes.join('；'),
        currentHeight, currentWeight, ''
      ]);
    });
    pushMoodsFor(s.id); // v1.79：紧跟本次课程全部动作之后的心情记录
  });

  // 独立心情（未关联某次训练）仍在末尾输出
  orphanMoods.forEach(pushMoodRow);
  return rows;
}

async function importJson(file) {
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || parsed.app !== 'FitLog' || !Array.isArray(parsed.exercises) || !Array.isArray(parsed.plans) || !Array.isArray(parsed.sessions)) {
      throw new Error('文件格式不正确，无法识别为FitLog备份');
    }
    const bodyCount = Array.isArray(parsed.bodyStats) ? parsed.bodyStats.length : 0;
    const moodCount = Array.isArray(parsed.moodNotes) ? parsed.moodNotes.length : 0;
    if (!confirm(`将恢复 ${parsed.exercises.length} 个动作、${parsed.plans.length} 个课程、${parsed.sessions.length} 条训练记录、${bodyCount} 条身高体重记录、${moodCount} 条心情记录。恢复会覆盖当前全部数据，确定继续吗？`)) return;
    for (const name of STORES) await clearStore(name);
    if (Array.isArray(parsed.categories)) {
      await put('meta', { key: 'categories', value: parsed.categories });
    }
    for (const item of parsed.exercises) if (item && item.id) await put('exercises', item);
    for (const item of parsed.plans) if (item && item.id) await put('plans', item);
    for (const item of parsed.sessions) if (item && item.id) await put('sessions', item);
    for (const item of parsed.bodyStats || []) if (item && item.id) await put('bodyStats', item);
    for (const item of parsed.moodNotes || []) if (item && item.id) await put('moodNotes', item);
    if (parsed.weeklySchedule && (parsed.weeklySchedule.weeks || parsed.weeklySchedule.cells)) {
      await saveWeeklySchedule(parsed.weeklySchedule);
      weeklyViewWeekStart = null;
    }
    // v1.75：恢复课程/动作快捷格子配置
    if (parsed.shortcuts) await saveShortcuts(parsed.shortcuts);
    showToast('备份恢复成功');
    await refreshCurrentPage();
  } catch (error) {
    alert(`恢复失败：${error.message}`);
  } finally {
    $('importJsonInput').value = '';
  }
}

async function updateStorageStatus() {
  try {
    const estimate = await navigator.storage?.estimate?.();
    $('storageStatus').textContent = estimate ? `浏览器存储估算：已使用 ${(estimate.usage / 1024 / 1024).toFixed(2)} MB。` : '本地数据库已就绪。';
  } catch {
    $('storageStatus').textContent = '本地数据库已就绪。';
  }
}

/* ===================== 运动数据分享导出 ===================== */
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch (_) {
    return false;
  }
}

const SHARE_RANGE_LABELS = { today: '今日', week: '本周', month: '本月', year: '本年', all: '全部' };

function getRangeStart(range) {
  const now = new Date();
  const start = new Date(now);
  if (range === 'today') {
    start.setHours(0, 0, 0, 0);
  } else if (range === 'week') {
    start.setHours(0, 0, 0, 0);
    start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  } else if (range === 'month') {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
  } else if (range === 'year') {
    start.setMonth(0, 1);
    start.setHours(0, 0, 0, 0);
  } else {
    return null;
  }
  return start.getTime();
}

function dataUrlToBlob(dataUrl) {
  const parts = String(dataUrl).split(',');
  const mime = (parts[0].match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
  const bytes = atob(parts[1] || '');
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

// 把 dataURL 图片导出为独立图片文件下载，返回 { name, blob } 供系统分享一并带上
function exportCheckinImages(sessions) {
  const out = [];
  let n = 0;
  for (const s of [...sessions].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt))) {
    for (const src of (s.images || [])) {
      n++;
      const day = isoDateLocal(new Date(s.startedAt));
      const name = `fitlog-截图-${day}-${n}.jpg`;
      const blob = dataUrlToBlob(src);
      downloadFile(name, blob, blob.type || 'image/jpeg');
      out.push({ name, blob });
    }
  }
  return out;
}

// 同步分享：从预加载缓存取数据，零 await 直接调分享（核心路径）
function exportShareDataSync(range = 'all') {
  const item = csvShareCache.training[range];
  if (!item) {
    showToast('数据准备中，请稍后再点一次');
    preloadTrainingShare();
    return;
  }
  if (item.empty) {
    showToast(`${SHARE_RANGE_LABELS[range] || '全部'}没有训练记录，无需导出`);
    return;
  }
  // 同步分享只带 CSV 单个附件（图片下载延后，避免拖累手势/canShare）
  shareText(item.text, 'FitLog 运动数据', [{ blob: item.blob, name: item.name }], () => {
    downloadFile(item.name, item.blob, 'text/csv;charset=utf-8');
    exportCheckinImages(item.scoped);
  });
}

// 异步兜底：仅缓存未就绪时使用（安卓可能仍受手势限制）
async function exportShareData(range = 'all') {
  if (csvShareCache.training[range]) { exportShareDataSync(range); return; }
  await preloadTrainingShare();
  exportShareDataSync(range);
}

// 单个动作的 CSV：含该动作全部训练历史、次数/时长、负重/容量与累计趋势
const EXERCISE_CSV_HEADER = ['训练日期', '训练时间', '课程', '动作类别', '动作', '模式', '组数', '总次数', '左侧次数', '右侧次数', '总时长秒', '最大重量kg', '单次容量kg×次', '累计次数', '累计时长秒', '累计容量kg×次', '分组明细', '备注', '身高cm', '体重kg'];

async function exportExerciseHistoryCsv(exerciseId) {
  const exercise = (await getAll('exercises')).find(e => e.id === exerciseId);
  if (!exercise) { showToast('动作不存在，无法导出'); return; }
  const records = collectExerciseHistoryRecords(await getAll('sessions'), exerciseId);
  if (!records.length) { showToast('该动作暂无训练记录，无需导出'); return; }

  const body = await getCurrentBody();
  const kind = exercise.pureVideo ? '纯视频跟练' : typeLabel(exercise.type);
  const rows = [EXERCISE_CSV_HEADER.slice()];
  let totalReps = 0;
  let totalSecs = 0;
  let totalVolume = 0;

  records.forEach(r => {
    totalReps += r.totalReps;
    totalSecs += r.totalSecs;
    totalVolume += r.volume;
    rows.push([
      dateLabel(r.date), r.date, r.planName, exercise.muscle || '', exercise.name || '', kind,
      r.setsCount,
      r.totalReps || '',
      r.leftReps || '',
      r.rightReps || '',
      r.totalSecs || '',
      r.maxWeight || '',
      r.volume || '',
      totalReps,
      totalSecs,
      totalVolume,
      r.sets.map(setDetailText).join('；'),
      r.sets.map(st => st.videoNote).filter(Boolean).join('；'),
      body?.height ?? '',
      body?.weight ?? ''
    ]);
  });

  const text = csvSerialize(rows);
  const safeName = String(exercise.name || '动作').replace(/[\\/:*?"<>|]/g, '').trim() || '动作';
  const csvFilename = `fitlog-${safeName}-动作数据-${new Date().toISOString().slice(0, 10)}.csv`;
  const csvBlob = makeCsvBlob(text);
  // 下载延后到分享发出之后；此入口仍有 await 取数，安卓可能受手势限制
  shareText(text, `FitLog ${safeName} 动作数据`, [{ blob: csvBlob, name: csvFilename }],
    () => downloadFile(csvFilename, csvBlob, 'text/csv;charset=utf-8'));
}

// ===== 预加载缓存——把 IndexedDB 异步读取提前到用户点击之前完成 =====
// 安卓要求 navigator.share 在用户手势的同步调用栈内执行，点击时不能再有 await
const csvShareCache = { training: {}, weekly: null };

function makeCsvBlob(text) {
  return new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' });
}

// 打开分享弹窗时后台预生成 5 个时间范围的 CSV
async function preloadTrainingShare() {
  const [sessions, body] = await Promise.all([getAll('sessions'), getCurrentBody()]);
  const moods = moodExportIncluded() ? (await getMoodNotes()) : [];
  for (const range of Object.keys(SHARE_RANGE_LABELS)) {
    const cutoff = getRangeStart(range);
    const scoped = cutoff ? sessions.filter(s => new Date(s.startedAt).getTime() >= cutoff) : sessions;
    const scopedMoods = moods.filter(m => !cutoff || new Date(m.createdAt).getTime() >= cutoff);
    const rows = buildTrainingCsvRows(scoped, body, scopedMoods);
    const text = csvSerialize(rows);
    const safeLabel = String(SHARE_RANGE_LABELS[range]).replace(/[\\/:*?"<>|]/g, '');
    const name = `fitlog-training-${safeLabel}-${new Date().toISOString().slice(0, 10)}.csv`;
    csvShareCache.training[range] = {
      text, name, scoped, empty: rows.length === 1, blob: makeCsvBlob(text)
    };
  }
}

// 课表预加载（进入课表页/切周时调用）
async function preloadWeeklyShare() {
  const text = await buildWeeklyCsvState();
  const name = `fitlog-课表-${mondayOfDate()}.csv`;
  csvShareCache.weekly = { text, name, blob: makeCsvBlob(text) };
}

// 调起系统分享面板，优先直接分享 CSV 等文件附件；若设备不支持分享该类型文件则自动降级为纯文本分享
// 新增 downloads 回调——下载（a.click）放到 navigator.share 发出之后执行，
// 避免抢先消耗 Android 用户手势；Gemini 原有的「纯文件 payload + 多附件降级单附件」策略保留
function shareText(text, title = 'FitLog 运动数据', files = [], downloads = null) {
  const runDownloads = () => {
    if (typeof downloads !== 'function') return;
    try { downloads(); } catch (_) {}
  };
  const copyFallback = (tip) => {
    copyText(text || '').then(ok => showToast(ok ? `${tip}内容已复制，请打开目标应用粘贴发送` : `${tip}CSV 已保存到下载目录，请手动发送`));
  };

  let canFiles = false;
  let shareFiles = [];

  if (files.length && typeof File === 'function' && typeof navigator.canShare === 'function') {
    try {
      shareFiles = files.map((item, i) => {
        const blob = item && item.blob ? item.blob : item;
        const name = (item && item.name) || `fitlog-file-${i + 1}.csv`;
        // 关键修复：Android Web Share 对 text/csv 兼容性差（canShare 误判 true 但 share 被系统拒绝）
        // Chrome 文档明确支持的「文本文档」是 text/plain；文件名仍保留 .csv，接收方按文件名识别即可
        const mime = /\.csv$/i.test(name) ? 'text/plain' : (blob.type || 'image/jpeg');
        return new File([blob], name, { type: mime });
      });
      // 优先尝试纯文件分享（payload 不带 text）
      if (navigator.canShare({ files: shareFiles })) {
        canFiles = true;
      } else {
        // 多文件（CSV + 图片）整体不支持时，尝试只分享第一个 CSV 文件
        const firstOnly = [shareFiles[0]];
        if (shareFiles.length > 1 && navigator.canShare({ files: firstOnly })) {
          shareFiles = firstOnly;
          canFiles = true;
        }
      }
    } catch (_) {}
  }

  if (!navigator.share) {
    runDownloads();
    copyFallback('当前环境不支持系统分享，');
    return;
  }

  const payload = canFiles ? { title, files: shareFiles } : { title, text: text || '' };
  const p = navigator.share(payload);  // 必须先同步调用，抢在手势失效前
  runDownloads();                      // 分享已发出，此时下载不再影响手势
  p.then(() => showToast(canFiles ? '已调起系统分享，CSV 文件已随分享发出' : '设备不支持文件直传，已切换为文本分享'))
    .catch(err => {
      if (err && err.name === 'AbortError') {
        copyText(text || '');
        showToast('已取消分享，CSV 文件已保存到下载目录');
      } else {
        copyFallback('系统分享未成功，');
      }
    });
}

async function refreshCurrentPage() {
  await renderHome();
  if (currentPage === 'exercises') await renderExercises();
  if (currentPage === 'plans') await renderPlans();
  if (currentPage === 'weekly') await renderWeeklyTable();
  if (currentPage === 'history') await renderHistory();
  if (currentPage === 'data') await updateStorageStatus();
}

function bindEvents() {
  // v1.76（问题250/251）：统计卡片与切换按钮
  document.addEventListener('click', async e => {
    const metricBtn = e.target.closest('[data-stats-metric]');
    if (metricBtn) { statsMetric = metricBtn.dataset.statsMetric; await renderStatsDialog(); return; }
    // v1.77（需求4）：左右三角翻页；切换周期类型时回到最近一段
    const navBtn = e.target.closest('[data-stats-period-nav]');
    if (navBtn) { await shiftStatsPeriod(navBtn.dataset.statsPeriodNav); return; }
    const periodBtn = e.target.closest('[data-stats-period]');
    if (periodBtn) { statsPeriod = periodBtn.dataset.statsPeriod; statsPeriodOffset = 0; await renderStatsDialog(); return; }
    const openBtn = e.target.closest('[data-open-stats]');
    if (openBtn) { await openStatsDialog(openBtn.dataset.openStats); return; }
    const weekBtn = e.target.closest('[data-week-stats]');
    if (weekBtn) { await openWeekStatsDialog(weekBtn.dataset.weekStats); return; }
    // v1.79（需求270）：本周统计的 ◀/▶ 翻页
    const weekNavBtn = e.target.closest('[data-week-stats-nav]');
    if (weekNavBtn) { await shiftWeekStats(weekNavBtn.dataset.weekStatsNav); return; }
  });

  // v1.75（问题253/254）：所有数字框旁的 ＋/－ 按钮统一处理，支持 0.5 步进
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-step-btn]');
    if (!btn) return;
    const input = btn.closest('.stepper')?.querySelector('input');
    if (!input) return;
    const step = Number(btn.dataset.stepBtn) || 1;
    const min = Number(input.min);
    const max = Number(input.max);
    const cur = Number(input.value);
    let next = (Number.isFinite(cur) ? cur : min) + step;
    next = Math.round(next * 2) / 2;
    if (Number.isFinite(min)) next = Math.max(min, next);
    if (Number.isFinite(max)) next = Math.min(max, next);
    input.value = String(next);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  // v1.82（需求274/275）：已绑定格子主体点击→查看课程/编辑动作；右上角 ✎ 或空格子→弹选择框换绑/清空
  document.addEventListener('click', async e => {
    // 角标（已绑定）和空格子：弹选择框换绑/清空
    const editBtn = e.target.closest('[data-shortcut-edit]');
    if (editBtn) {
      const [kind, idx] = editBtn.dataset.shortcutEdit.split(':');
      await openShortcutDialog(kind, Number(idx));
      return;
    }
    // 已绑定格子主体：课程→查看课程，动作→编辑动作
    const openBtn = e.target.closest('[data-shortcut-open]');
    if (openBtn) {
      const [kind, idx] = openBtn.dataset.shortcutOpen.split(':');
      const id = (await getShortcuts())[kind][Number(idx)];
      if (!id) return;
      if (kind === 'plans') {
        await showPlanDetail(id);
      } else {
        const ex = (await getAll('exercises')).find(x => x.id === id);
        if (ex) openExerciseEditor(ex);
      }
      return;
    }
    const pickBtn = e.target.closest('[data-shortcut-pick]');
    if (pickBtn) { await pickShortcut(pickBtn.dataset.shortcutPick); }
  });
  $('clearShortcutBtn')?.addEventListener('click', clearShortcut);

  document.querySelectorAll('.nav-item').forEach(btn => btn.addEventListener('click', () => navigate(btn.dataset.page)));
  document.querySelectorAll('[data-go]').forEach(btn => btn.addEventListener('click', () => navigate(btn.dataset.go, { focus: btn.dataset.focus })));
  document.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.close;
    if (id === 'exerciseDialog') setVideoPreviewSrc(null);
    if (id === 'detailDialog' || id === 'runnerDialog') stopAllVideos();
    closeDialog(id);
  }));
  $('homeStartBtn').addEventListener('click', () => navigate('plans'));
  $('helpBtn').addEventListener('click', () => openDialog('helpDialog'));
  // v1.61：手动检查更新
  $('btnCheckUpdate')?.addEventListener('click', () => checkForAppUpdate());

  // 动作库事件
  $('addExerciseBtn').addEventListener('click', () => openExerciseEditor());
  $('exerciseForm').addEventListener('submit', saveExercise);
  $('exerciseSearch').addEventListener('input', renderExercises);
  $('clearExerciseSearchBtn').addEventListener('click', () => {
    $('exerciseSearch').value = '';
    syncSearchClearState('exerciseSearch');
    renderExercises();
    $('exerciseSearch').focus();
  });
  $('muscleFilter').addEventListener('change', renderExercises);

  $('addCustomCategoryBtn').addEventListener('click', async () => {
    const cat = prompt('请输入新的动作分类名称（如：臀腿、腰腹、胸、背、肩、手臂）：');
    if (cat && cat.trim()) {
      await addCustomCategory(cat.trim());
      showToast(`已添加分类“${cat.trim()}”`);
    }
  });

  $('exercisePureVideo').addEventListener('change', applyPureVideoMode);

  $('exerciseVideoFile').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      showToast('视频超过 25MB，建议选较短示范视频或填视频链接');
    }
    draftExerciseVideoBlob = file;
    $('exerciseVideoUrl').value = '';
    setVideoPreviewSrc(file);
  });

  $('exerciseVideoUrl').addEventListener('input', e => {
    const url = e.target.value.trim();
    if (url) {
      draftExerciseVideoBlob = null;
      $('exerciseVideoFile').value = '';
      setVideoPreviewSrc(url);
    } else if (!draftExerciseVideoBlob) {
      setVideoPreviewSrc(null);
    }
  });

  $('clearExerciseVideoBtn').addEventListener('click', () => {
    draftExerciseVideoBlob = null;
    $('exerciseVideoFile').value = '';
    $('exerciseVideoUrl').value = '';
    setVideoPreviewSrc(null);
  });

  $('tempoPresetSelect').addEventListener('change', e => {
    const key = e.target.value;
    if (!key || !TEMPO_PRESETS[key]) return;
    renderTempoPhaseEditor(TEMPO_PRESETS[key].phases);
    showToast('已套用节拍模板，可按需调整秒数或阶段');
  });

  $('addTempoPhaseBtn').addEventListener('click', () => {
    const current = collectTempoPhasesFromEditor();
    current.push({ label: '呼气发力', seconds: 2, countOut: false, voice: '呼气发力' });
    renderTempoPhaseEditor(current);
  });

  $('tempoPhaseList').addEventListener('click', e => {
    const delBtn = e.target.closest('[data-remove-phase]');
    if (!delBtn) return;
    const idx = Number(delBtn.dataset.removePhase);
    const current = collectTempoPhasesFromEditor();
    current.splice(idx, 1);
    renderTempoPhaseEditor(current);
  });

  // v1.64（问题216）：点色块切换该阶段颜色，限制在默认动作的红/黄/绿三色库内
  $('tempoPhaseList').addEventListener('click', e => {
    const chip = e.target.closest('.tp-color-chip');
    if (!chip) return;
    const palette = chip.closest('.tp-color-palette');
    if (!palette) return;
    palette.querySelectorAll('.tp-color-chip').forEach(b => b.classList.toggle('selected', b === chip));
  });

  // 动作详情 Tab 与图表切换
  $('detailTabs').addEventListener('click', e => {
    const tabBtn = e.target.closest('[data-detail-tab]');
    if (!tabBtn || !activeDetailExerciseId) return;
    showExerciseDetail(activeDetailExerciseId, tabBtn.dataset.detailTab, activeChartMetric);
  });

  $('detailContent').addEventListener('click', async e => {
    const photo = e.target.closest('[data-session-photo]');
    if (photo) {
      $('imagePreviewImg').src = photo.dataset.sessionPhoto;
      openDialog('imagePreviewDialog');
      return;
    }
    const exportBtn = e.target.closest('[data-export-exercise-history]');
    if (exportBtn && activeDetailExerciseId) {
      await exportExerciseHistoryCsv(activeDetailExerciseId);
      return;
    }
    const metricBtn = e.target.closest('[data-chart-metric]');
    if (!metricBtn || !activeDetailExerciseId) return;
    showExerciseDetail(activeDetailExerciseId, 'history', metricBtn.dataset.chartMetric);
  });

  // 本周课表事件
  $('editWeeklyBtn').addEventListener('click', () => {
    showToast('点表格里任意格子即可填写或关联课程');
    document.querySelector('.weekly-table')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  $('weeklyCellSaveBtn').addEventListener('click', saveWeeklyCell);
  $('weeklyCellClearBtn').addEventListener('click', clearWeeklyCell);
  // v1.55（问题191）：勾选「用上周课表」→ 复制上一周安排到当前查看周
  const useLastWeek = $('weeklyUseLastWeek');
  if (useLastWeek) useLastWeek.addEventListener('change', async event => {
    if (!event.target.checked) return;
    const ok = await copyLastWeekToCurrent();
    if (!ok) { event.target.checked = false; return; }
    await renderWeeklyTable();
    showToast('已沿用上周课表');
  });
  // v1.52（问题181）：同一时段添加多个课程
  const addWeeklyPlanBtn = $('weeklyCellAddPlanBtn');
  if (addWeeklyPlanBtn) addWeeklyPlanBtn.addEventListener('click', () => {
    const select = $('weeklyCellPlan');
    const id = select?.value || '';
    if (!id) { showToast('请先选择一个课程'); return; }
    if (weeklyEditingPlanIds.includes(id)) { showToast('这个课程已经加过了'); return; }
    weeklyEditingPlanIds.push(id);
    if (select) select.value = '';
    renderWeeklyCellPlanList();
  });

  $('weeklyWeekSelect').addEventListener('change', async event => {
    await switchWeeklyWeek(event.target.value);
  });
  $('weeklyPrevBtn').addEventListener('click', async () => {
    const ws = await ensureWeeklyViewWeek();
    await switchWeeklyWeek(addDaysToDate(ws, -7), true);
  });
  $('weeklyNextBtn').addEventListener('click', async () => {
    const ws = await ensureWeeklyViewWeek();
    await switchWeeklyWeek(addDaysToDate(ws, 7), true);
  });
  $('weeklyTodayBtn').addEventListener('click', async () => {
    // v1.67（问题226）：原来用库里存的 currentWeekStart，跨周后仍是旧周，点「本周」看似没反应。
    // 改为按真实日期算本周，并允许创建空周。
    await switchWeeklyWeek(mondayOfDate(), true);
  });
  $('weeklyHistoryBtn').addEventListener('click', async () => {
    openDialog('weeklyHistoryDialog');
    await renderWeeklyHistory();
  });
  $('downloadWeeklyTemplateBtn').addEventListener('click', downloadWeeklyTemplate);
  $('weeklyLandscapeBtn').addEventListener('click', toggleWeeklyLandscape);
  $('weeklySavePngBtn').addEventListener('click', saveWeeklyPng);
  // v2.05（需求316）：预览弹窗里的图片分享；v2.06：已取消「直接下载」按钮，只保留「分享图片」
  if ($('weeklyPngSaveBtn')) $('weeklyPngSaveBtn').addEventListener('click', () => {
    if (!shareWeeklyPngFile()) showToast('当前环境不支持分享图片，请长按图片保存到相册');
  });
  $('importWeeklyBtn').addEventListener('click', () => {
    $('weeklyImportText').value = '';
    $('weeklyImportFileDialog').value = '';
    weeklyImportParsed = null;
    $('weeklyImportPreview').innerHTML = '<p class="muted">请选择文件或粘贴内容后预览。</p>';
    $('weeklyImportConfirmBtn').disabled = true;
    openDialog('weeklyImportDialog');
  });
  $('weeklyImportFileDialog').addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      $('weeklyImportText').value = text;
      await previewWeeklyImport();
      showToast(`已读取 ${file.name}，请确认预览后导入`);
    } catch (error) {
      showToast(`读取文件失败：${error.message}`);
    }
  });
  $('weeklyImportText').addEventListener('input', () => { previewWeeklyImport(); });
  $('weeklyImportConfirmBtn').addEventListener('click', applyWeeklyImport);
  // v1.39：包一层避免把 MouseEvent 当作 weekStart 传入
  $('exportWeeklyBtn').addEventListener('click', () => exportWeeklyCsv());

  $('clearWeeklyBtn').addEventListener('click', async () => {
    const ws = await ensureWeeklyViewWeek();
    if (!confirm(`确定清空 ${ws} 这一周的所有安排吗？历史其他周不受影响。`)) return;
    await saveWeekCells(ws, {});
    weeklyCopiedFromWeek = null;
    await renderWeeklyTable();
    showToast('当前周课表已清空');
  });

  // 课程事件
  $('addPlanBtn').addEventListener('click', () => openPlanEditor());
  // v1.59（问题202）：课程检索
  $('planSearch').addEventListener('input', () => { syncSearchClearState('planSearch'); renderPlans(); });
  $('clearPlanSearchBtn').addEventListener('click', () => {
    $('planSearch').value = '';
    syncSearchClearState('planSearch');
    renderPlans();
    $('planSearch').focus();
  });
  $('planForm').addEventListener('submit', savePlan);
  $('startSingleTrainBtn').addEventListener('click', startSingleTraining);
  // v1.77（需求5）：单动作参数一改就实时重算预计用时（输入与 ＋/－ 步进都覆盖）
  ['singleSets', 'singleTarget', 'singleRest'].forEach(id => {
    const el = $(id);
    if (!el) return;
    const recalc = () => updateSingleEstimate(singleTrainExercise);
    el.addEventListener('input', recalc);
    el.addEventListener('change', recalc); // ＋/－ 步进只派发 change
  });
  $('previewPlanBtn').addEventListener('click', previewPlanDraft);
  $('previewBackToEditBtn').addEventListener('click', () => closeDialog('planPreviewDialog'));
  $('previewSavePlanBtn').addEventListener('click', savePlan);
  let planSearchTimer = null;
  $('planExerciseSearch').addEventListener('input', () => {
    syncDraftItemsFromDom();
    syncSearchClearState('planExerciseSearch');
    clearTimeout(planSearchTimer);
    planSearchTimer = setTimeout(() => renderPlanEditorLists(), 180);
  });
  $('clearPlanExerciseSearchBtn').addEventListener('click', () => {
    syncDraftItemsFromDom();
    $('planExerciseSearch').value = '';
    syncSearchClearState('planExerciseSearch');
    renderPlanEditorLists();
    $('planExerciseSearch').focus();
  });

  // 身高体重
  $('bodyEditBtn').addEventListener('click', openBodyStatsDialog);
  $('bodyChartWrap').addEventListener('click', openBodyDetailDialog);
  $('openBodyDetailBtn').addEventListener('click', () => { closeDialog('bodyStatsDialog'); openBodyDetailDialog(); });
  $('saveBodyBtn').addEventListener('click', saveBodyStatsFromDialog);
  $('bodyDetailAddBtn').addEventListener('click', () => { closeDialog('bodyDetailDialog'); openBodyStatsDialog(); });
  $('bodyDetailExportBtn').addEventListener('click', exportBodyDetailCsv);

  // 运动打卡
  $('quickCheckinBtn').addEventListener('click', openCheckinDialog);
  $('quickMoodBtn').addEventListener('click', openMoodDialog);
  $('saveMoodBtn').addEventListener('click', saveMoodNoteFromDialog);
  $('viewMoodHistoryBtn').addEventListener('click', async () => { await renderMoodHistory(); openDialog('moodHistoryDialog'); });
  $('exportMoodBtn').addEventListener('click', exportMoodNotes);
  $('moodExportToggle').addEventListener('change', e => { setMoodExportIncluded(e.target.checked); showToast(e.target.checked ? '已开启：导出包含心情记录（立即生效）' : '已关闭：导出不含心情记录（立即生效）'); });
  $('moodHistoryList').addEventListener('click', async e => {
    const del = e.target.closest('[data-mood-delete]');
    if (!del) return;
    if (!confirm('删除这条心情记录？')) return;
    await remove('moodNotes', del.dataset.moodDelete);
    await renderMoodHistory();
    showToast('已删除心情记录');
  });
  $('checkinType').addEventListener('change', toggleCheckinFields);
  $('saveCheckinBtn').addEventListener('click', saveCheckin);
  $('saveSessionDateBtn').addEventListener('click', saveSessionDate); // v1.87（需求284）
  $('checkinPhotos').addEventListener('change', handleCheckinPhotos);
  $('checkinPhotoPreview').addEventListener('click', e => {
    const remove = e.target.closest('[data-checkin-photo-remove]');
    if (remove) {
      draftCheckinImages.splice(Number(remove.dataset.checkinPhotoRemove), 1);
      renderCheckinPhotoPreview();
      return;
    }
    const view = e.target.closest('[data-checkin-photo-view]');
    if (view) {
      $('imagePreviewImg').src = draftCheckinImages[Number(view.dataset.checkinPhotoView)];
      openDialog('imagePreviewDialog');
    }
  });

  $('toggleQuickCustomBtn').addEventListener('click', () => {
    const panel = $('quickCustomPanel');
    const isHidden = panel.classList.toggle('hidden');
    $('quickCustomArrow').textContent = isHidden ? '▾' : '▴';
  });

  $('saveQuickCustomBtn').addEventListener('click', handleQuickCustomExerciseForPlan);

  $('planExerciseChoices').addEventListener('click', async e => {
    const editBtn = e.target.closest('[data-edit-exercise]');
    if (!editBtn) return;
    e.preventDefault();
    const ex = (await getAll('exercises')).find(x => x.id === editBtn.dataset.editExercise);
    if (!ex) { showToast('动作不存在'); return; }
    syncDraftItemsFromDom();
    openExerciseEditor(ex);
  });

  $('planExerciseChoices').addEventListener('change', async e => {
    const box = e.target.closest('.plan-ex-check');
    if (!box) return;
    syncDraftItemsFromDom();
    const id = box.value;
    if (box.checked) {
      if (!draftPlanItems.some(i => i.exerciseId === id)) {
        const ex = (await getAll('exercises')).find(x => x.id === id);
        // v1.46：纯视频动作加入课程时固定 1组 / 1次 / 休息30秒（不再沿用旧动作里残留的 30）
        draftPlanItems.push(ex?.pureVideo ? {
          exerciseId: id,
          sets: 1,
          target: 1,
          restSeconds: 30,
          weight: 0
        } : {
          exerciseId: id,
          sets: ex?.defaultTarget?.sets ?? 3,
          target: ex?.defaultTarget?.target ?? 12,
          restSeconds: ex?.defaultTarget?.restSeconds ?? 45,
          weight: 0
        });
      }
    } else {
      draftPlanItems = draftPlanItems.filter(i => i.exerciseId !== id);
    }
    await renderPlanEditorLists();
  });

  $('selectedPlanItems').addEventListener('click', async e => {
    const upBtn = e.target.closest('[data-move-up]');
    const downBtn = e.target.closest('[data-move-down]');
    const pinFirstBtn = e.target.closest('[data-pin-first]');
    const remBtn = e.target.closest('[data-remove-sel]');
    const againBtn = e.target.closest('[data-add-again]');
    if (!upBtn && !downBtn && !pinFirstBtn && !remBtn && !againBtn) return;
    syncDraftItemsFromDom();
    if (pinFirstBtn) {
      const idx = Number(pinFirstBtn.dataset.pinFirst);
      if (idx > 0) {
        const [moved] = draftPlanItems.splice(idx, 1);
        draftPlanItems.unshift(moved);
        showToast('已置顶该动作');
        await renderPlanEditorLists();
      }
    } else if (upBtn) {
      const idx = Number(upBtn.dataset.moveUp);
      if (idx > 0) {
        [draftPlanItems[idx - 1], draftPlanItems[idx]] = [draftPlanItems[idx], draftPlanItems[idx - 1]];
        await renderPlanEditorLists();
      }
    } else if (downBtn) {
      const idx = Number(downBtn.dataset.moveDown);
      if (idx < draftPlanItems.length - 1) {
        [draftPlanItems[idx], draftPlanItems[idx + 1]] = [draftPlanItems[idx + 1], draftPlanItems[idx]];
        await renderPlanEditorLists();
      }
    } else if (againBtn) {
      const idx = Number(againBtn.dataset.addAgain);
      const source = draftPlanItems[idx];
      if (source) {
        draftPlanItems.splice(idx + 1, 0, { ...source });
        showToast('已再安排一次该动作，可用上下箭头调整间隔');
        await renderPlanEditorLists();
      }
    } else if (remBtn) {
      const idx = Number(remBtn.dataset.removeSel);
      draftPlanItems.splice(idx, 1);
      await renderPlanEditorLists();
    }
  });

  // 执行器与数据备份事件（暂停/停止已移到训练界面底部倒计时两侧）
  $('runnerCloseBtn').addEventListener('click', closeRunner);

  // 恢复训练：弹窗（兼容旧入口）与续练浮窗共用同一套恢复逻辑
  const resumeYes = $('resumeTrainingYes');
  const resumeNo = $('resumeTrainingNo');
  if (resumeYes) resumeYes.addEventListener('click', async () => {
    closeDialog('resumeTrainingDialog');
    await resumeTrainingFromSnapshot();
  });
  if (resumeNo) resumeNo.addEventListener('click', () => {
    closeDialog('resumeTrainingDialog');
    clearRunnerSnapshot();
    hideResumeFloat();
    showToast('已放弃上次的训练进度');
  });
  const floatGo = $('resumeFloatGo');
  if (floatGo) floatGo.addEventListener('click', resumeTrainingFromSnapshot);
  const floatClose = $('resumeFloatClose');
  if (floatClose) floatClose.addEventListener('click', () => {
    clearRunnerSnapshot();
    hideResumeFloat();
    showToast('已放弃上次的训练进度');
  });

  $('exportJsonBtn').addEventListener('click', exportJson);
  // v2.04（需求315）：备份弹窗里的三个出口——下载、分享、复制备份内容兜底（v2.07：按钮改名「下载 / 分享 / 关闭」并排一行）
  const backupDlBtn = $('backupDirectDownloadBtn');
  if (backupDlBtn) backupDlBtn.addEventListener('click', () => {
    const cur = backupExportState;
    if (!cur) return;
    downloadFile(cur.filename, cur.blob, 'application/json');
    markBackupDone();
    showToast('已发起下载：' + cur.filename + '（若下载文件夹里没有，请改用「分享」或「复制备份内容」）');
  });
  const backupShareBtn = $('backupShareBtn');
  if (backupShareBtn) backupShareBtn.addEventListener('click', () => {
    const cur = backupExportState;
    if (!cur) return;
    if (!shareBackupFile(cur)) showToast('当前环境不支持文件分享，请点「下载」或「复制备份内容」');
  });
  const backupCopyBtn = $('backupCopyBtn');
  if (backupCopyBtn) backupCopyBtn.addEventListener('click', () => {
    const cur = backupExportState;
    if (!cur) return;
    copyText(cur.text).then(ok => showToast(ok ? '备份内容已复制，可粘贴到备忘录等位置保存' : '复制失败，请改用「下载」或「分享」'));
  });
  // 备份提醒弹窗
  const backupLaterBtn = $('backupRemindLater');
  if (backupLaterBtn) backupLaterBtn.addEventListener('click', () => closeDialog('backupReminderDialog'));
  const backupNowBtn = $('backupRemindNow');
  if (backupNowBtn) backupNowBtn.addEventListener('click', async () => {
    closeDialog('backupReminderDialog');
    await exportJson();
  });
  $('btnExportShare').addEventListener('click', () => { preloadTrainingShare(); openDialog('shareDialog'); });
  $('quickExportShareBtn').addEventListener('click', () => { preloadTrainingShare(); openDialog('shareDialog'); });
  // 点击处理函数同步，零 await，保证 navigator.share 在手势栈内
  $('shareDialog').addEventListener('click', e => {
    const rangeBtn = e.target.closest('[data-share-range]');
    if (!rangeBtn) return;
    closeDialog('shareDialog');
    exportShareDataSync(rangeBtn.dataset.shareRange);
  });
  $('importJsonInput').addEventListener('change', event => importJson(event.target.files?.[0]));

  const testBeepBtn = $('btnTestBeep');
  if (testBeepBtn) testBeepBtn.addEventListener('click', () => {
    unlockAudio();
    playBeep(880, 160, 2);
    showToast('已触发滴滴提示音');
  });
  // v1.46：音量设置（训练中喇叭与设置页共用）
  const volOpen = $('btnOpenVolume');
  if (volOpen) volOpen.addEventListener('click', () => openVolumeDialog());
  const bindVolumeSlider = (id, valId, key, preview) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('input', e => {
      const pct = Number(e.target.value) || 0;
      voiceSettings[key] = pct / 100;
      const lab = $(valId); if (lab) lab.textContent = `${pct}%`;
      saveVoiceSettings();
      if (preview) preview();
    });
  };
  bindVolumeSlider('speechVolume', 'speechVolumeVal', 'speechVolume');
  bindVolumeSlider('cueVolume', 'cueVolumeVal', 'cueVolume', () => playBeep(880, 120, 1));
  bindVolumeSlider('videoVolume', 'videoVolumeVal', 'videoVolume', applyVideoVolume);
  const volumeReplay = $('volumeReplayCueBtn');
  if (volumeReplay) volumeReplay.addEventListener('click', () => {
    unlockAudio();
    if (volumeReplayFn) volumeReplayFn();
    else if (voiceSettings.mode === 'beep') playCountCue();
    else speak('第1次，第2次，第3次，做得很棒。', true, 'key');
  });

  // 语音音色设置
  const voiceModeSel = $('voiceMode');
  const voiceSelect = $('voiceSelect');
  const voicePitch = $('voicePitch');
  const voiceRate = $('voiceRate');
  const syncVoiceControls = () => {
    if (voiceModeSel) voiceModeSel.value = voiceSettings.mode;
    if (voicePitch) { voicePitch.value = voiceSettings.pitch; const v = $('voicePitchVal'); if (v) v.textContent = Number(voiceSettings.pitch).toFixed(1); }
    if (voiceRate) { voiceRate.value = voiceSettings.rate; const v = $('voiceRateVal'); if (v) v.textContent = Number(voiceSettings.rate).toFixed(1); }
    if (voiceSelect) voiceSelect.value = voiceSettings.voiceURI || '';
  };
  syncVoiceControls();
  if (voiceModeSel) voiceModeSel.addEventListener('change', e => { voiceSettings.mode = e.target.value; saveVoiceSettings(); showToast('播报模式已保存'); });
  if (voiceSelect) voiceSelect.addEventListener('change', e => { voiceSettings.voiceURI = e.target.value; saveVoiceSettings(); showToast('语音音色已保存'); });
  if (voicePitch) voicePitch.addEventListener('input', e => {
    voiceSettings.pitch = Number(e.target.value);
    const v = $('voicePitchVal'); if (v) v.textContent = voiceSettings.pitch.toFixed(1);
  });
  if (voicePitch) voicePitch.addEventListener('change', () => { saveVoiceSettings(); });
  if (voiceRate) voiceRate.addEventListener('input', e => {
    voiceSettings.rate = Number(e.target.value);
    const v = $('voiceRateVal'); if (v) v.textContent = voiceSettings.rate.toFixed(1);
  });
  if (voiceRate) voiceRate.addEventListener('change', () => { saveVoiceSettings(); });

  const testVoiceBtn = $('btnTestVoice');
  if (testVoiceBtn) testVoiceBtn.addEventListener('click', () => {
    unlockAudio();
    const voice = pickPreferredVoice();
    const name = voice ? voice.name : '系统默认语音';
    if (voiceSettings.mode === 'beep') {
      playCountCue();
      showToast('当前为“仅提示音”模式，已播放滴滴声');
      return;
    }
    speak('第1次，第2次，第3次，做得很棒。', true, 'key');
    playCountCue();
    showToast(`正在试听：${name}`);
  });

  // 切后台只暂停；退出页面/返回缓存页时彻底关闭视频声音
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      // v1.66（问题223）：iOS 原生全屏退出瞬间系统可能报 hidden，
      // 此时不要暂停刚恢复内联播放的视频；真正切后台仍照常暂停。
      if (!(isIOSDevice() && Date.now() - iosVideoFullscreenExitAt < 1200)) pauseAllVideos();
      // 训练进行中切后台：保存快照，便于回来续练
      if (runner && runner.phase !== 'done' && !runner.paused) saveRunnerSnapshot();
    } else {
      // v1.46：切回前台时系统可能已释放唤醒锁，重新申请，避免屏幕随后变黑
      if (runner && runner.phase !== 'done' && !runner.paused) requestWakeLock();
    }
  });
  window.addEventListener('pagehide', () => {
    stopAllVideos();
    if (runner && runner.phase !== 'done' && !runner.paused) saveRunnerSnapshot();
  });
  window.addEventListener('beforeunload', stopAllVideos);
  window.addEventListener('pageshow', event => {
    if (event.persisted) stopAllVideos();
  });

  document.body.addEventListener('click', async event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.exerciseDetail) showExerciseDetail(target.dataset.exerciseDetail, 'info', 'primary');
    if (target.dataset.singleTrain) { openSingleTrainDialog(target.dataset.singleTrain); return; }
    if (target.dataset.editExercise) {
      const e = (await getAll('exercises')).find(x => x.id === target.dataset.editExercise);
      if (e) openExerciseEditor(e);
    }
    if (target.dataset.deleteExercise) {
      const id = target.dataset.deleteExercise;
      const plans = await getAll('plans');
      if (plans.some(p => (p.items || []).some(i => i.exerciseId === id))) {
        showToast('该动作正在课程中使用，请先从课程移除');
        return;
      }
      if (confirm('确定删除这个动作吗？')) {
        await remove('exercises', id);
        await renderExercises();
        showToast('动作已删除');
      }
    }
    if (target.dataset.historyExport) {
      await exportWeeklyCsv(target.dataset.historyExport);
      return;
    }
    if (target.dataset.historyView) {
      weeklyViewWeekStart = target.dataset.historyView;
      closeDialog('weeklyHistoryDialog');
      await renderWeeklyTable();
      return;
    }
    if (target.dataset.historyDelete) {
      const ws = target.dataset.historyDelete;
      if (!confirm(`确定删除 ${ws} 这一周的历史课表吗？删除后无法恢复。`)) return;
      const schedule = await getWeeklySchedule();
      delete schedule.weeks[ws];
      if (weeklyViewWeekStart === ws) weeklyViewWeekStart = schedule.currentWeekStart;
      await saveWeeklySchedule(schedule);
      await renderWeeklyHistory();
      await renderWeeklyTable();
      showToast('历史周已删除');
      return;
    }
    if (target.dataset.viewPlan) showPlanDetail(target.dataset.viewPlan);
    if (target.dataset.weeklyViewPlan) { showPlanDetail(target.dataset.weeklyViewPlan); return; }
    if (target.dataset.weeklyCell) {
      const [day, slot] = target.dataset.weeklyCell.split('|');
      if (WEEK_DAYS.includes(day) && WEEK_SLOTS.some(s => s.key === slot)) {
        await openWeeklyCellEditor(day, slot);
      }
      return;
    }
    // v1.45：课程列表排序（上移/下移/置顶）
    if (target.dataset.planUp || target.dataset.planDown || target.dataset.planPin) {
      const id = target.dataset.planUp || target.dataset.planDown || target.dataset.planPin;
      const ordered = sortPlansForDisplay(await getAll('plans'));
      const idx = ordered.findIndex(p => p.id === id);
      if (idx < 0) return;
      if (target.dataset.planPin) {
        ordered[idx].pinned = !ordered[idx].pinned;
      } else if (target.dataset.planUp && idx > 0) {
        [ordered[idx - 1], ordered[idx]] = [ordered[idx], ordered[idx - 1]];
      } else if (target.dataset.planDown && idx < ordered.length - 1) {
        [ordered[idx + 1], ordered[idx]] = [ordered[idx], ordered[idx + 1]];
      } else {
        return;
      }
      await persistPlanOrder(ordered);
      await renderPlans();
      return;
    }
    if (target.dataset.editPlan) {
      const p = (await getAll('plans')).find(x => x.id === target.dataset.editPlan);
      if (p) openPlanEditor(p);
    }
    if (target.dataset.deletePlan && confirm('确定删除这套课程吗？')) {
      await remove('plans', target.dataset.deletePlan);
      await renderPlans();
      showToast('课程已删除');
    }
    if (target.dataset.startPlan) startPlan(target.dataset.startPlan);
    if (target.dataset.sessionPhoto) {
      $('imagePreviewImg').src = target.dataset.sessionPhoto;
      openDialog('imagePreviewDialog');
      return;
    }
    if (target.dataset.sessionDetail) showSessionDetail(target.dataset.sessionDetail);
    // v1.87（需求284）：改日期入口
    if (target.dataset.sessionDate) { await openSessionDateDialog(target.dataset.sessionDate); return; }
    if (target.dataset.sessionMood) { await openSessionMoodDialog(target.dataset.sessionMood); return; }
    if (target.dataset.sessionDelete && confirm('确定删除这条训练记录吗？删除后无法恢复。')) {
      await remove('sessions', target.dataset.sessionDelete);
      await refreshCurrentPage();
      showToast('训练记录已删除');
    }
  });

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    $('installBtn').classList.remove('hidden');
  });
  $('installBtn').addEventListener('click', async () => {
    if (!deferredInstallPrompt) {
      showToast('请使用浏览器菜单中的“安装应用”或“添加到主屏幕”');
      return;
    }
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $('installBtn').classList.add('hidden');
  });
}

async function init() {
  loadVoiceSettings();
  initAudioUnlock();
  initPullRefresh();
  bindEvents();

  // 系统声音列表通常是异步加载的，多次尝试填充音色下拉
  refreshVoiceSelect();
  [300, 1200].forEach(delay => setTimeout(refreshVoiceSelect, delay));

  const versionEl = $('appVersion');
  if (versionEl) versionEl.textContent = `v${APP_VERSION}`;
  const versionDataEl = $('appVersionData');
  if (versionDataEl) versionDataEl.textContent = `v${APP_VERSION}`;

  try {
    db = await openDatabase();
    await seedData();
    await migrateActionPack();
    await migrateActionPackV126();
    await migrateActionPackLatest();
    await migrateBeatHoldColorV134();
    await migrateActionPackV136();
    await fixBuiltinActionTypesV146();
    await fixBuiltinTempoV147();
    await lockTimedActionsV189(); // v1.89：把 7 个节奏类动作锁定为计时型，防止被 v1.46 类型修复改回
    await seedDefaultWarmupPlans();
    await seedStretchPlansV152(); // v1.52（问题178）：3 门 6–7 分钟拉伸课程
    await seedBackReliefPlanV174(); // v1.74：腰背舒缓（8 个专属动作 + 1 门默认课程）
    await migrateBackActionNamesV176(); // v1.76（问题256）：整合重复动作，历史记录一并迁移
    await seedSoothingPlansV181(); // v1.81（需求273）：腰背舒缓（改造）+ 胸肩颈背舒缓（新建），专属节拍动作
    await dedupCalmActionNamesV189(); // v1.89：舒缓动作去「·舒缓」后缀，重名的改指向默认动作并删重复项
    await seedCoreShapingPlanV188(); // v1.88：默认课程「核心塑形·腹肌训练」，引用现有动作，只播种一次
    await populateCategorySelects();
    await renderShortcutGrids();
    await renderHome();

    // v1.33：判断是否"重新打开软件"。sessionStorage 在进程被杀后会清空，
    // 因此在没有会话标记时一律回主页、清掉旧训练快照；同一会话内刷新才恢复上次页面。
    let isNewOpen = false;
    try {
      isNewOpen = sessionStorage.getItem(SESSION_FLAG_KEY) !== '1';
      sessionStorage.setItem(SESSION_FLAG_KEY, '1');
    } catch (_) { isNewOpen = true; }
    if (isNewOpen) {
      clearRunnerSnapshot();
      hideResumeFloat();
      navigate('home', { persist: false, scroll: false });
    } else {
      restoreSavedPage();
      // 同会话刷新：若仍有未完成训练，恢复续练浮窗
      if (loadRunnerSnapshot()) showResumeFloat();
    }
    $('storageStatus').textContent = '本地数据库已连接。';

    // 首次使用：记录起点（备份7天计时用）；首次打开只弹一次使用说明，不弹备份提示
    let firstLaunch = 0;
    try { firstLaunch = Number(localStorage.getItem(FIRST_LAUNCH_KEY)) || 0; } catch (_) {}
    if (!firstLaunch) {
      firstLaunch = Date.now();
      try { localStorage.setItem(FIRST_LAUNCH_KEY, String(firstLaunch)); } catch (_) {}
    }
    let helpShown = false;
    try { helpShown = localStorage.getItem(HELP_SHOWN_KEY) === '1'; } catch (_) {}

    if (!helpShown) {
      try { localStorage.setItem(HELP_SHOWN_KEY, '1'); } catch (_) {}
      openDialog('helpDialog');
    } else {
      // v1.33：不再在启动时弹"继续训练"。同会话的未完成训练由浮窗承接；
      // 重新打开软件已回主页并清掉旧快照，这里只需检查备份提醒。
      setTimeout(() => checkBackupReminder(), 600);
    }
  } catch (error) {
    console.error(error);
    alert(`FitLog初始化失败：${error.message}。请使用较新的Chrome浏览器，并确认未处于无痕模式。`);
  }
  // v1.93（需求289）：外壳高度跟随可视视口；软键盘弹出/收起时重排编辑弹窗
  syncAppShellHeight();
  window.addEventListener('resize', syncAppShellHeight);
  // v2.01（需求307）：横竖屏切换时按新宽度重新缩放 8 个快捷格子的字号
  window.addEventListener('resize', () => {
    fitShortcutLabels($('planShortcutGrid'));
    fitShortcutLabels($('exerciseShortcutGrid'));
  });
  if (window.visualViewport) {
    const onViewportChange = () => {
      syncAppShellHeight();
      if (document.querySelector('dialog.kb-dialog[open]')) fitKbDialogsToViewport();
    };
    window.visualViewport.addEventListener('resize', onViewportChange);
    window.visualViewport.addEventListener('scroll', onViewportChange);
  }
  registerServiceWorker();
}

// v1.61：注册 SW 并监听新版本。首次安装不提示，只有旧版控制页面时发现新版才算"可更新"。
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!(location.protocol === 'https:' || location.hostname === 'localhost')) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.register('./sw.js').then(reg => {
    swRegistration = reg;
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if ((nw.state === 'installed' || nw.state === 'activated') && hadController) {
          swUpdateReady = true; // 新版本已就绪，等用户下拉或点按钮时刷新生效
        }
      });
    });
    // 新 SW 接管页面时兜底：某些时序下新版本已 skipWaiting 激活，updatefound 不会再触发
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && navigator.serviceWorker.controller) swUpdateReady = true;
    });
    // 每次打开主动查一次新版，做到"联网打开即发现"
    reg.update().catch(() => {});
  }).catch(error => console.warn('Service Worker注册失败', error));
}

// v1.61：等待 updatefound 安装完成（带超时），返回是否有新版本就绪
function waitForUpdateReady(timeoutMs = 5000) {
  return new Promise(resolve => {
    if (swUpdateReady) return resolve(true);
    const started = Date.now();
    const timer = setInterval(() => {
      if (swUpdateReady) { clearInterval(timer); resolve(true); }
      else if (Date.now() - started >= timeoutMs) { clearInterval(timer); resolve(false); }
    }, 120);
  });
}

// v1.61：检查更新。有新版则（训练中先存快照）刷新页面加载新代码；无新版按来源给提示。
async function checkForAppUpdate({ fromPull = false } = {}) {
  if (!('serviceWorker' in navigator) || !swRegistration) {
    if (!fromPull) showToast('当前环境不支持在线更新');
    return false;
  }
  let foundEvent = false;
  const onFound = () => { foundEvent = true; };
  swRegistration.addEventListener('updatefound', onFound, { once: true });
  try {
    await swRegistration.update();
  } catch (_) {
    swRegistration.removeEventListener('updatefound', onFound);
    if (!fromPull) showToast('检查更新失败，请联网后重试');
    return false;
  }
  const ready = await waitForUpdateReady(5000);
  swRegistration.removeEventListener('updatefound', onFound);
  if (!ready) {
    if (!fromPull) showToast(foundEvent ? '新版本下载中，稍后下拉即可更新' : '已是最新版本');
    return false;
  }
  if (runner && runner.phase !== 'done') saveRunnerSnapshot();
  showToast('发现新版本，正在更新…');
  setTimeout(() => location.reload(), 400);
  return true;
}

document.addEventListener('DOMContentLoaded', init);