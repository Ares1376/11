"use strict";

/* =========================
   Supabase 公共统计
   注意：Supabase SDK 和配置应放在 index.html 中
========================= */

const SUPABASE_URL = String(
  window.SUPABASE_URL || ""
).trim();

const SUPABASE_ANON_KEY = String(
  window.SUPABASE_ANON_KEY || ""
).trim();

let supabaseClient = null;

function isValidHttpUrl(value) {
  try {
    const url = new URL(value);

    return (
      url.protocol === "http:" ||
      url.protocol === "https:"
    );
  } catch {
    return false;
  }
}

if (!window.supabase) {
  console.warn("Supabase SDK 没有成功加载");
} else if (!isValidHttpUrl(SUPABASE_URL)) {
  console.warn(
    "Supabase URL 无效，请检查 index.html 中的 SUPABASE_URL"
  );
} else if (!SUPABASE_ANON_KEY) {
  console.warn(
    "Supabase anon key 为空，请检查 index.html 中的 SUPABASE_ANON_KEY"
  );
} else {
  supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
  );
}

function getCompletionReported() {
  return localStorage.getItem(
    "officeCompletionReported"
  ) === "true";
}

function getStartedReported() {
  return sessionStorage.getItem(
    "officeStartedReported"
  ) === "true";
}

function getVisitReported() {
  return sessionStorage.getItem(
    "officeVisitReported"
  ) === "true";
}

async function recordPublicEvent(eventName) {
  if (!supabaseClient) {
    console.warn("Supabase 未配置，无法记录统计数据");
    return;
  }

  try {
    const { error } = await supabaseClient.rpc(
      "record_game_event",
      {
        event_name: eventName
      }
    );

    if (error) {
      console.warn(
        `统计事件 ${eventName} 记录失败：`,
        error
      );
    }
  } catch (error) {
    console.warn(
      `统计事件 ${eventName} 请求失败：`,
      error
    );
  }
}

async function loadPublicStats() {
  const visitCount = document.getElementById(
    "visitCount"
  );

  const completionRate = document.getElementById(
    "completionRate"
  );

  if (!visitCount || !completionRate) return;

  if (!supabaseClient) {
    visitCount.textContent = "—";
    completionRate.textContent = "—";
    return;
  }

  try {
    const { data, error } = await supabaseClient.rpc(
      "get_game_stats"
    );

    if (error) {
      throw error;
    }

    const stats = Array.isArray(data)
      ? data[0]
      : data;

    if (!stats) return;

    const visits = Number(stats.visits || 0);
    const started = Number(stats.started || 0);
    const completed = Number(stats.completed || 0);

    const rate = started > 0
      ? ((completed / started) * 100).toFixed(1)
      : "0.0";

    visitCount.textContent =
      visits.toLocaleString();

    completionRate.textContent = `${rate}%`;
  } catch (error) {
    console.warn("读取公开统计失败：", error);

    visitCount.textContent = "—";
    completionRate.textContent = "—";
  }
}

async function recordVisitOncePerSession() {
  if (getVisitReported()) return;

  sessionStorage.setItem(
    "officeVisitReported",
    "true"
  );

  await recordPublicEvent("visit");
}

async function recordStartOncePerSession() {
  if (getStartedReported()) return;

  sessionStorage.setItem(
    "officeStartedReported",
    "true"
  );

  await recordPublicEvent("started");
}

async function recordCompletionOncePerBrowser() {
  if (getCompletionReported()) return;

  localStorage.setItem(
    "officeCompletionReported",
    "true"
  );

  await recordPublicEvent("completed");
}

/* =========================
   基础工具
========================= */

const SAVE_KEY = "officeSurvivalSaveV2";

const $ = id => document.getElementById(id);

function clamp(value, min = 0, max = 100) {
  return Math.max(
    min,
    Math.min(max, Number(value) || 0)
  );
}

function randomInt(min, max) {
  return Math.floor(
    Math.random() * (max - min + 1)
  ) + min;
}

function chance(probability) {
  return Math.random() < probability;
}

function shuffle(array) {
  const result = [...array];

  for (
    let index = result.length - 1;
    index > 0;
    index -= 1
  ) {
    const randomIndex = Math.floor(
      Math.random() * (index + 1)
    );

    [
      result[index],
      result[randomIndex]
    ] = [
      result[randomIndex],
      result[index]
    ];
  }

  return result;
}

function formatEffects(effects) {
  const names = {
    hp: "生命",
    hunger: "饥饿",
    energy: "精力",
    stress: "压力",
    mental: "精神",
    performance: "表现",
    money: "现金",
    fatigue: "疲劳",
    clues: "线索",
    socialCount: "社交",
    restCount: "休息",
    workCount: "工作"
  };

  return Object.entries(effects)
    .filter(([, value]) => value !== 0)
    .map(([key, value]) => {
      const name = names[key] || key;
      const symbol = value > 0 ? "+" : "";

      return `${name}${symbol}${value}`;
    })
    .join("、");
}

/* =========================
   游戏状态
========================= */

const state = {
  day: 1,
  eventIndex: 0,
  eventsToday: [],
  eventHistory: [],

  hp: 100,
  hunger: 15,
  energy: 80,
  stress: 20,
  mental: 80,
  performance: 50,
  money: 100,
  fatigue: 0,

  clues: 0,
  socialCount: 0,
  restCount: 0,
  workCount: 0,
  skippedLunch: 0,
  overtimeDays: 0,
  nightShiftCount: 0,

  flags: {
    hadLunch: false,
    secretRoom: false
  },

  log: [],
  gameOver: false
};

let isHandlingChoice = false;
let transitionTimer = null;
let toastTimer = null;

/* =========================
   随机事件池
========================= */

const EVENTS = [
  {
    id: "email",
    type: "工作",
    minDay: 1,
    title: "一封没有主题的邮件",
    text: "发件人是你自己，发送时间却是明天。",
    choices: [
      {
        text: "打开邮件",
        effects: {
          mental: -8,
          stress: 14,
          clues: 1
        },
        risk: 0.1,
        fail: "心理崩溃",
        log: "邮件里只有一句话：不要回复这封邮件。"
      },
      {
        text: "删除邮件",
        effects: {
          stress: -5,
          performance: -2
        },
        log: "你删除了邮件，但垃圾箱里多了一封新的邮件。"
      },
      {
        text: "转发给老板",
        effects: {
          performance: 4,
          stress: 10
        },
        log: "老板回复：收到。你不知道他收到了什么。"
      }
    ]
  },

  {
    id: "boss",
    type: "高风险",
    minDay: 1,
    title: "老板突然站在你身后",
    text: "老板没有说话，只是看着你的屏幕。",
    choices: [
      {
        text: "立刻切回工作页面",
        effects: {
          performance: 5,
          stress: 12,
          energy: -4
        },
        log: "你以每秒三百次的速度切回了工作页面。"
      },
      {
        text: "主动汇报进度",
        effects: {
          performance: 9,
          stress: 16,
          mental: -5
        },
        risk: 0.12,
        fail: "生命归零",
        log: "你开始汇报工作，老板的表情逐渐变得复杂。"
      },
      {
        text: "假装正在思考",
        effects: {
          stress: -3,
          performance: -4
        },
        log: "你皱起眉头。老板点了点头，然后离开了。"
      }
    ]
  },

  {
    id: "chat",
    type: "摸鱼",
    minDay: 1,
    title: "工作群突然安静了",
    text: "这是一个危险的信号。所有人似乎都在等待某个人先说话。",
    choices: [
      {
        text: "偷偷刷五分钟手机",
        effects: {
          mental: 8,
          stress: -6,
          performance: -3
        },
        log: "你假装查看工作资料，实际上看完了五条新闻。"
      },
      {
        text: "主动发送一个表情包",
        effects: {
          mental: 10,
          stress: -8,
          performance: -2,
          socialCount: 1
        },
        log: "群里沉默了三秒，随后所有人开始装作没看见。"
      },
      {
        text: "继续盯着工作群",
        effects: {
          stress: 8,
          mental: -3
        },
        log: "你什么都没做，但精神已经完成了一次加班。"
      }
    ]
  },

  {
    id: "snack",
    type: "补给",
    minDay: 1,
    title: "抽屉里发现一包神秘零食",
    text: "包装上的保质期已经模糊不清，但它散发着令人安心的香味。",
    choices: [
      {
        text: "勇敢吃掉",
        effects: {
          hunger: -20,
          mental: 5
        },
        risk: 0.08,
        fail: "饥饿昏倒",
        log: "零食的味道很难描述，但你的胃暂时停止了抗议。"
      },
      {
        text: "留给明天的自己",
        effects: {
          hunger: 5,
          mental: 2
        },
        log: "你把零食放回抽屉，并郑重地写下了日期。"
      },
      {
        text: "送给同事",
        effects: {
          mental: 7,
          stress: -4,
          performance: 2,
          socialCount: 1
        },
        log: "同事感动地收下了零食，并表示下次会议叫上你。"
      }
    ]
  },

  {
    id: "aircon",
    type: "办公室",
    minDay: 1,
    title: "空调温度被调到了 16 度",
    text: "办公室里的每个人都开始穿外套，但没人愿意第一个提出意见。",
    choices: [
      {
        text: "调高温度",
        effects: {
          mental: 6,
          stress: -5
        },
        log: "你拯救了办公室，也成为了空调遥控器的保管人。"
      },
      {
        text: "默默穿上外套",
        effects: {
          energy: -3,
          stress: 3
        },
        log: "你决定接受这份来自公司的寒意。"
      },
      {
        text: "发动全员投票",
        effects: {
          mental: 8,
          performance: -2,
          stress: -4,
          socialCount: 1
        },
        log: "投票结果显示：所有人都想调高温度，但没人想负责。"
      }
    ]
  },

  {
    id: "toilet",
    type: "休息",
    minDay: 1,
    title: "你去了一趟洗手间",
    text: "这是今天唯一一个没有人追问‘进度怎么样了’的地方。",
    choices: [
      {
        text: "快速返回工位",
        effects: {
          energy: 3,
          stress: -2
        },
        log: "你短暂逃离了办公室的视线。"
      },
      {
        text: "安静坐五分钟",
        effects: {
          energy: 8,
          stress: -10,
          mental: 8,
          restCount: 1
        },
        log: "你获得了五分钟真正意义上的私人时间。"
      },
      {
        text: "浏览工作群",
        effects: {
          stress: 7,
          mental: -2
        },
        log: "你发现大家都在讨论同一件事：什么时候下班。"
      }
    ]
  },

  {
    id: "lunch",
    type: "午餐",
    minDay: 1,
    title: "午餐时间到了",
    text: "你的胃发出了足以让隔壁部门听见的声音。",
    choices: [
      {
        text: "去楼下吃饭",
        effects: {
          hunger: -35,
          energy: 8,
          stress: -8,
          money: -20,
          hadLunch: 1
        },
        log: "你吃了一顿正常的午餐，重新获得了短暂的人类感。"
      },
      {
        text: "点一份外卖",
        condition: () => state.money >= 25,
        effects: {
          hunger: -30,
          energy: 4,
          stress: -5,
          money: -25,
          hadLunch: 1
        },
        log: "外卖比预计晚了二十分钟，但至少它最终出现了。"
      },
      {
        text: "不吃了，继续工作",
        effects: {
          hunger: 18,
          performance: 6,
          mental: -8,
          hadLunch: 1
        },
        log: "你把午餐时间献给了工作，工作没有表示感谢。"
      }
    ]
  },

  {
    id: "printer",
    type: "探索",
    minDay: 1,
    title: "打印机开始自行工作",
    text: "它打印出了一张没有人提交过的会议通知。",
    choices: [
      {
        text: "拿走通知",
        effects: {
          clues: 1,
          stress: 8,
          mental: -3
        },
        log: "通知上的会议时间是今晚 23:45。"
      },
      {
        text: "立刻关掉打印机",
        effects: {
          stress: -3,
          performance: -1
        },
        log: "打印机停止了，但办公室另一头响起了启动声。"
      },
      {
        text: "把通知交给行政",
        effects: {
          performance: 3,
          stress: 4
        },
        log: "行政说这已经是本周第四次了。"
      }
    ]
  },

  {
    id: "elevator",
    type: "探索",
    minDay: 1,
    title: "电梯停在了不存在的楼层",
    text: "电梯显示屏上出现了一个公司通讯录里没有的楼层。",
    choices: [
      {
        text: "走出去看看",
        effects: {
          energy: -8,
          stress: 10,
          clues: 1
        },
        risk: 0.16,
        fail: "会议迷宫",
        log: "走廊尽头传来打印机工作的声音。你决定先回去。"
      },
      {
        text: "按下关门键",
        effects: {
          stress: -4,
          mental: 3
        },
        log: "电梯恢复正常，仿佛什么都没有发生。"
      }
    ]
  },

  {
    id: "presentation",
    type: "工作",
    minDay: 2,
    title: "临时汇报被提前了",
    text: "你的演示文稿还有三页没有完成，而会议已经开始倒计时。",
    choices: [
      {
        text: "现场补完",
        effects: {
          performance: 14,
          energy: -20,
          stress: 15,
          fatigue: 20,
          workCount: 1
        },
        log: "你完成了汇报，虽然最后一页只有一个感叹号。"
      },
      {
        text: "删掉三页内容",
        effects: {
          performance: 5,
          stress: 7,
          mental: 2
        },
        log: "你把复杂问题成功压缩成了一页空白。"
      },
      {
        text: "诚实说明还没准备好",
        effects: {
          performance: -9,
          stress: -4,
          mental: 8
        },
        log: "你第一次在会议上说出了实话，空气安静了下来。"
      }
    ]
  },

  {
    id: "delivery",
    type: "补给",
    minDay: 2,
    title: "外卖到了，但不是你的",
    text: "外卖袋上写着你的名字，订单内容却是一份超辣套餐。",
    choices: [
      {
        text: "吃掉它",
        effects: {
          hunger: -35,
          mental: 6,
          energy: 5
        },
        risk: 0.1,
        fail: "饥饿昏倒",
        log: "你吃完了外卖，并决定永远不再相信外卖平台。"
      },
      {
        text: "寻找真正的主人",
        effects: {
          mental: 8,
          stress: -7,
          socialCount: 1
        },
        log: "你找到了外卖的主人，对方送了你一瓶饮料。"
      },
      {
        text: "重新点一份",
        condition: () => state.money >= 25,
        effects: {
          money: -25,
          hunger: -30,
          mental: 8
        },
        log: "你花钱买到了确定性。"
      }
    ]
  },
{
    id: "firealarm",
    type: "高风险",
    minDay: 2,
    title: "消防警报突然响了",
    text: "大家都站了起来，但老板仍然坐在原地。",
    choices: [
      {
        text: "立刻撤离",
        effects: {
          energy: -8,
          stress: -5,
          mental: 5
        },
        log: "你安全离开了办公室，并在楼下获得了短暂自由。"
      },
      {
        text: "留下确认情况",
        effects: {
          performance: 4,
          stress: 18,
          fatigue: 12
        },
        risk: 0.14,
        fail: "精力耗尽",
        log: "警报最终被认定为误报，但你的心跳没有恢复正常。"
      }
    ]
  },

  {
    id: "secret",
    type: "探索",
    minDay: 3,
    title: "你发现了一扇隐藏的门",
    text: "门上贴着一张纸：这里没有任何秘密。",
    choices: [
      {
        text: "推门进入",
        effects: {
          clues: 2,
          stress: 15,
          energy: -12
        },
        risk: 0.2,
        fail: "会议迷宫",
        extra: {
          secretRoom: true
        },
        log: "门后是一间堆满历年会议纪要的房间。"
      },
      {
        text: "拍照后离开",
        effects: {
          clues: 1,
          stress: 3
        },
        log: "你拍下了照片。照片里的门比现实中多了一层。"
      },
      {
        text: "假装从未见过",
        effects: {
          mental: 5,
          stress: -5
        },
        log: "你转身离开，并努力忘记刚才发生的一切。"
      }
    ]
  },

  {
    id: "salary",
    type: "金钱",
    minDay: 3,
    title: "财务发来一条神秘通知",
    text: "通知内容只有一句话：本月工资可能提前，也可能没有。",
    choices: [
      {
        text: "认真阅读附件",
        effects: {
          performance: 3,
          stress: 8,
          money: 20
        },
        log: "你从附件中找到了一个隐藏的报销入口。"
      },
      {
        text: "回复‘收到’",
        effects: {
          stress: 3,
          mental: 3
        },
        log: "你发送了职场中最万能的两个字。"
      },
      {
        text: "立即规划辞职",
        effects: {
          mental: 15,
          stress: -12,
          performance: -5
        },
        log: "你认真规划了辞职，最后发现还需要先活到发薪日。"
      }
    ]
  },

  {
    id: "coffee",
    type: "补给",
    minDay: 2,
    title: "茶水间里出现了神秘咖啡",
    text: "没人知道是谁买的，但所有人都假装它是公共资源。",
    choices: [
      {
        text: "喝掉咖啡",
        effects: {
          energy: 20,
          stress: 8,
          hunger: 4
        },
        log: "咖啡非常苦，但你感觉自己暂时拥有了灵魂。"
      },
      {
        text: "给自己冲一杯淡茶",
        effects: {
          energy: 7,
          stress: -3,
          mental: 3
        },
        log: "你选择了温和路线，身体对此表示赞许。"
      },
      {
        text: "把咖啡留给老板",
        effects: {
          performance: 6,
          stress: 5
        },
        log: "老板喝完咖啡后说你很有团队精神。"
      }
    ]
  },

  {
    id: "meeting",
    type: "会议",
    minDay: 1,
    title: "一个本可以发邮件解决的会议",
    text: "会议已经持续了四十分钟，但还没有人说明会议目的。",
    choices: [
      {
        text: "认真记录",
        effects: {
          performance: 5,
          energy: -8,
          mental: -4
        },
        log: "你记录了很多内容，但没有一句是结论。"
      },
      {
        text: "提出总结",
        effects: {
          performance: 10,
          stress: 12,
          mental: -5
        },
        risk: 0.08,
        fail: "心理崩溃",
        log: "你主动总结会议，所有人突然把问题交给了你。"
      },
      {
        text: "保持沉默",
        effects: {
          energy: -3,
          stress: 3
        },
        log: "你成功在会议中保持了存在感最低的状态。"
      }
    ]
  },

  {
    id: "friday",
    type: "终局",
    minDay: 5,
    title: "星期五下午四点五十九分",
    text: "老板发来消息：下班前还有一个小任务。",
    choices: [
      {
        text: "接受最后的任务",
        effects: {
          performance: 12,
          energy: -18,
          stress: 15,
          fatigue: 18
        },
        log: "你完成了最后的任务，老板说下周还有一个更小的任务。"
      },
      {
        text: "关闭电脑，准时下班",
        effects: {
          mental: 18,
          stress: -15,
          performance: -4,
          restCount: 1
        },
        log: "你合上电脑。整个办公室仿佛失去了重力。"
      },
      {
        text: "把任务安排到下周",
        effects: {
          performance: 3,
          stress: -6,
          mental: 5
        },
        log: "你把问题留给了未来的自己。"
      }
    ]
  }
];

/* =========================
   初始化和界面绑定
========================= */

document.addEventListener("DOMContentLoaded", async () => {
  bindEvents();
  checkSavedGame();

  await recordVisitOncePerSession();
  await loadPublicStats();
});

function bindEvents() {
  $("startButton").addEventListener("click", () => {
    resetState();
    startGame();
  });

  $("continueButton").addEventListener("click", () => {
    if (loadGame()) {
      startGame(true);
    }
  });

  $("saveButton").addEventListener("click", () => {
    saveGame();
    showToast("游戏已保存");
  });

  $("resetButton").addEventListener("click", () => {
    const confirmed = window.confirm(
      "确定要重新开始吗？当前进度将被清除。"
    );

    if (!confirmed) return;

    localStorage.removeItem(SAVE_KEY);
    resetState();
    startGame();
  });

  $("restartButton").addEventListener("click", () => {
    resetState();
    startGame();
  });

  $("endingRestartButton").addEventListener("click", () => {
    resetState();
    startGame();
  });

  $("choiceList").addEventListener("click", (event) => {
    const button = event.target.closest(".choice-button");

    if (!button || button.disabled || isHandlingChoice) {
      return;
    }

    const choiceIndex = Number(button.dataset.choiceIndex);
    handleChoice(choiceIndex);
  });

  $("nightChoices").addEventListener("click", (event) => {
    const button = event.target.closest("[data-night-choice]");

    if (!button || button.disabled) return;

    handleNightShiftChoice(button.dataset.nightChoice);
  });
}

function resetState() {
  state.day = 1;
  state.eventIndex = 0;
  state.eventsToday = [];
  state.eventHistory = [];

  state.hp = 100;
  state.hunger = 15;
  state.energy = 80;
  state.stress = 20;
  state.mental = 80;
  state.performance = 50;
  state.money = 100;
  state.fatigue = 0;

  state.clues = 0;
  state.socialCount = 0;
  state.restCount = 0;
  state.workCount = 0;
  state.skippedLunch = 0;
  state.overtimeDays = 0;
  state.nightShiftCount = 0;

  state.flags = {
    hadLunch: false,
    secretRoom: false
  };

  state.log = [];
  state.gameOver = false;
  isHandlingChoice = false;
}

async function startGame(isLoaded = false) {
  hideAllScreens();
  $("gameScreen").classList.remove("hidden");

  await recordStartOncePerSession();

  if (!isLoaded || state.eventsToday.length === 0) {
    createDailyEvents();
    addLog("你来到了办公室。今天也要努力活下去。");
  } else {
    addLog("游戏进度已恢复。");
  }

  updateUI();
  showCurrentEvent();
}

function hideAllScreens() {
  $("startScreen").classList.add("hidden");
  $("gameScreen").classList.add("hidden");
  $("deathScreen").classList.add("hidden");
  $("endingScreen").classList.add("hidden");
  $("nightShift").classList.add("hidden");
  $("dayTransition").classList.add("hidden");
}

/* =========================
   事件随机与防重复
========================= */

function createDailyEvents() {
  const eligible = EVENTS.filter((event) => {
    return state.day >= event.minDay;
  });

  const dailyCount = state.day >= 3 ? 8 : 7;
  const todayIds = new Set();
  const recentStrong = state.eventHistory.slice(-10);
  const recentWeak = state.eventHistory.slice(-24);

  const scored = eligible.map((event) => {
    let score = Math.random() * 100;

    if (recentStrong.includes(event.id)) {
      score -= 80;
    } else if (recentWeak.includes(event.id)) {
      score -= 35;
    }

    if (state.day === 5 && event.id === "friday") {
      score += 90;
    }

    return { event, score };
  });

  const selected = [];

  while (selected.length < dailyCount && scored.length > 0) {
    const available = scored
      .filter((item) => !todayIds.has(item.event.id))
      .sort((a, b) => b.score - a.score);

    if (available.length === 0) break;

    let chosen = null;

    for (const item of available) {
      const sameTypeCount = selected.filter(
        (selectedEvent) => selectedEvent.type === item.event.type
      ).length;

      if (sameTypeCount < 2) {
        chosen = item;
        break;
      }
    }

    if (!chosen) chosen = available[0];

    selected.push(chosen.event);
    todayIds.add(chosen.event.id);
  }

  if (selected.length < dailyCount) {
    const rest = shuffle(
      eligible.filter((event) => !todayIds.has(event.id))
    );

    selected.push(...rest.slice(0, dailyCount - selected.length));
  }

  state.eventsToday = shuffle(selected);
  state.eventIndex = 0;

  state.eventHistory.push(
    ...state.eventsToday.map((event) => event.id)
  );

  if (state.eventHistory.length > 40) {
    state.eventHistory = state.eventHistory.slice(-40);
  }

  const hasLunch = state.eventsToday.some(
    (event) => event.id === "lunch"
  );

  if (!hasLunch) {
    const lunchEvent = EVENTS.find(
      (event) => event.id === "lunch"
    );

    if (lunchEvent && state.eventsToday.length > 0) {
      const replaceIndex = randomInt(
        0,
        state.eventsToday.length - 1
      );

      state.eventsToday[replaceIndex] = lunchEvent;
    }
  }

  if (state.day === 5) {
    const hasFriday = state.eventsToday.some(
      (event) => event.id === "friday"
    );

    if (!hasFriday) {
      const fridayEvent = EVENTS.find(
        (event) => event.id === "friday"
      );

      if (fridayEvent && state.eventsToday.length > 0) {
        state.eventsToday[
          state.eventsToday.length - 1
        ] = fridayEvent;
      }
    }
  }

  state.eventsToday = shuffle(state.eventsToday);
}

/* =========================
   显示当前事件
========================= */

function showCurrentEvent() {
  if (state.gameOver) return;

  if (state.eventIndex >= state.eventsToday.length) {
    endDay();
    return;
  }

  const event = state.eventsToday[state.eventIndex];

  $("eventType").textContent = event.type;
  $("eventTitle").textContent = event.title;
  $("eventText").textContent = event.text;
  $("eventCount").textContent =
    `事件 ${state.eventIndex + 1} / ${state.eventsToday.length}`;

  updateCharacter(event);

  const choiceList = $("choiceList");
  choiceList.innerHTML = "";

  event.choices.forEach((choice, index) => {
    const button = document.createElement("button");

    button.type = "button";
    button.className = "choice-button";
    button.dataset.choiceIndex = String(index);
    button.textContent = choice.text;

    if (choice.condition && !choice.condition()) {
      button.disabled = true;
      button.title = "当前条件不足";
    }

    choiceList.appendChild(button);
  });
}

function updateCharacter(event) {
  const character = $("character");
  if (!character) return;

  character.classList.remove(
    "move-left",
    "move-right",
    "move-bounce",
    "move-walk",
    "state-normal",
    "state-tired",
    "state-shocked"
  );

  const isTired =
    state.energy <= 28 ||
    state.fatigue >= 65 ||
    state.mental <= 28;

  character.classList.add(
    isTired ? "state-tired" : "state-normal"
  );

  if (
    event.type === "补给" ||
    event.type === "午餐" ||
    event.id === "coffee" ||
    event.id === "snack" ||
    event.id === "delivery"
  ) {
    character.classList.add("move-right");
  } else if (
    event.type === "探索" ||
    event.id === "printer" ||
    event.id === "elevator" ||
    event.id === "secret"
  ) {
    character.classList.add("move-left");
  } else if (
    event.type === "休息" ||
    event.type === "摸鱼"
  ) {
    character.classList.add("move-bounce");
  } else {
    character.classList.add("move-walk");
  }

  if (event.type === "高风险" || event.type === "终局") {
    character.classList.remove("state-normal", "state-tired");
    character.classList.add("state-shocked");
  }
}

/* =========================
   处理选择
========================= */

function handleChoice(choiceIndex) {
  if (isHandlingChoice || state.gameOver) return;

  const event = state.eventsToday[state.eventIndex];
  if (!event || !event.choices[choiceIndex]) return;

  const choice = event.choices[choiceIndex];

  if (choice.condition && !choice.condition()) {
    showToast("当前条件不足，无法选择");
    return;
  }

  isHandlingChoice = true;

  document.querySelectorAll(".choice-button").forEach((button) => {
    button.disabled = true;
  });

  if (choice.risk && chance(choice.risk)) {
    addLog(choice.log || "事情的发展超出了你的预期。");

    window.setTimeout(() => {
      triggerDeath(choice.fail || "意外事故");
    }, 500);

    return;
  }

  applyEffects(choice.effects || {});

  if (choice.extra) {
    applyExtra(choice.extra);
  }

  addLog(choice.log || "你做出了一个决定。");

  const effectsText = formatEffects(choice.effects || {});
  if (effectsText) {
    addLog(`状态变化：${effectsText}`);
  }

  updateUI();

  const deathReason = checkDeath();
  if (deathReason) {
    window.setTimeout(() => {
      triggerDeath(deathReason);
    }, 550);
    return;
  }

  state.eventIndex += 1;

  window.setTimeout(() => {
    isHandlingChoice = false;
    showCurrentEvent();
    saveGame();
  }, 550);
}

function applyExtra(extra) {
  if (typeof extra === "function") {
    extra();
    return;
  }

  if (!extra || typeof extra !== "object") return;

  Object.entries(extra).forEach(([key, value]) => {
    if (key === "hadLunch") {
      state.flags.hadLunch = Boolean(value);
    } else if (key === "secretRoom") {
      state.flags.secretRoom = Boolean(value);
    } else if (key in state) {
      if (typeof state[key] === "number") {
        state[key] += Number(value);
      } else {
        state[key] = value;
      }
    }
  });
}

function applyEffects(effects) {
  Object.entries(effects || {}).forEach(([key, value]) => {
    if (key === "hadLunch") {
      state.flags.hadLunch = true;
      return;
    }

    if (key === "secretRoom") {
      state.flags.secretRoom = Boolean(value);
      return;
    }

    if (key in state && typeof state[key] === "number") {
      state[key] += Number(value);
    }
  });

  state.hp = clamp(state.hp);
  state.hunger = clamp(state.hunger);
  state.energy = clamp(state.energy);
  state.stress = clamp(state.stress);
  state.mental = clamp(state.mental);
  state.performance = clamp(state.performance);
  state.fatigue = clamp(state.fatigue);
  state.money = Math.max(0, Number(state.money) || 0);
  state.clues = Math.max(0, Number(state.clues) || 0);
  state.socialCount = Math.max(0, Number(state.socialCount) || 0);
  state.restCount = Math.max(0, Number(state.restCount) || 0);
  state.workCount = Math.max(0, Number(state.workCount) || 0);
}

/* =========================
   每天结束
========================= */

function endDay() {
  if (state.gameOver) return;

  if (!state.flags.hadLunch) {
    state.hunger += 12;
    state.mental -= 5;
    state.skippedLunch += 1;
  }

  state.hunger += 8 + state.day * 2;
  state.stress += 5 + state.day;
  state.fatigue += 5;

  if (state.energy < 25) state.hp -= 8;
  if (state.hunger > 75) state.hp -= 5;
  if (state.overtimeDays >= 2) state.fatigue += 10;

  applyEffects({});
  updateUI();
  addLog(`第 ${state.day} 天的正常工作结束了。`);

  const deathReason = checkDeath();
  if (deathReason) {
    triggerDeath(deathReason);
    return;
  }

  if (state.day >= 5) {
    showEnding();
    return;
  }

  const nightShiftProbability = Math.min(
    0.28 + state.day * 0.08,
    0.60
  );

  if (chance(nightShiftProbability)) {
    showNightShift();
  } else {
    showDayTransition();
  }
}

function continueToNextDay() {
  if (state.gameOver) return;

  state.day += 1;
  state.eventIndex = 0;
  state.flags.hadLunch = false;

  addLog(`第 ${state.day} 天开始。`);
  createDailyEvents();
  updateUI();
  showCurrentEvent();
  saveGame();
}

/* =========================
   夜班环节
========================= */

function showNightShift() {
  if (state.gameOver) return;

  $("gameScreen").classList.add("hidden");
  $("nightShift").classList.remove("hidden");

  window.setTimeout(() => {
    $("nightShift").classList.add("show");
  }, 30);

  $("nightClock").textContent = `${18 + state.day}:01`;

  document.querySelectorAll(".night-choice").forEach((button) => {
    button.disabled = false;
    button.classList.remove("selected");
  });

  updateCharacter({ type: "高风险", id: "night-shift" });
}

function handleNightShiftChoice(choiceType) {
  const overlay = $("nightShift");
  if (!overlay || state.gameOver) return;

  const buttons = document.querySelectorAll(".night-choice");

  buttons.forEach((button) => {
    button.disabled = true;
    if (button.dataset.nightChoice === choiceType) {
      button.classList.add("selected");
    }
  });

  let effects;
  let message;

  if (choiceType === "stay") {
    effects = {
      performance: 16,
      energy: -25,
      stress: 20,
      fatigue: 28,
      hunger: 12
    };
    state.overtimeDays += 1;
    state.nightShiftCount += 1;
    message = "你留下来加班。办公室的灯一直亮到了深夜。";
  } else if (choiceType === "negotiate") {
    effects = {
      performance: 7,
      energy: -13,
      stress: 8,
      fatigue: 14,
      hunger: 8
    };
    state.nightShiftCount += 1;
    message = "你只处理了最重要的部分，成功把夜班压缩到了最低限度。";
  } else if (choiceType === "leave") {
    effects = {
      performance: -8,
      stress: -9,
      mental: 12,
      energy: 8,
      fatigue: -5
    };
    message = "你关掉电脑离开了办公室。身后传来了老板的叹气声。";
  } else {
    buttons.forEach((button) => {
      button.disabled = false;
    });
    return;
  }

  applyEffects(effects);
  addLog(message);
  addLog(`夜班状态变化：${formatEffects(effects)}`);
  updateUI();

  const deathReason = checkDeath();
  if (deathReason) {
    window.setTimeout(() => {
      overlay.classList.remove("show");

      window.setTimeout(() => {
        overlay.classList.add("hidden");
        triggerDeath(deathReason);
      }, 400);
    }, 700);
    return;
  }

  window.setTimeout(() => {
    overlay.classList.remove("show");

    window.setTimeout(() => {
      overlay.classList.add("hidden");
      showDayTransition();
    }, 450);
  }, 700);
}

/* =========================
   每日过渡动画
========================= */

function showDayTransition() {
  if (state.gameOver) return;

  $("gameScreen").classList.add("hidden");
  $("dayTransition").classList.remove("hidden");

  $("transitionTitle").textContent = `第 ${state.day} 天结束`;
  $("transitionText").textContent =
    "你终于暂时离开了办公室。夜晚属于你，但明天还会到来。";
  $("transitionProgressBar").style.width = "0%";
  $("transitionCountdown").textContent = "下一天将在 3 秒后开始";

  window.setTimeout(() => {
    $("dayTransition").classList.add("show");
    $("transitionProgressBar").style.width = "100%";
  }, 30);

  let remaining = 3;

  if (transitionTimer) {
    window.clearInterval(transitionTimer);
  }

  transitionTimer = window.setInterval(() => {
    remaining -= 1;

    if (remaining > 0) {
      $("transitionCountdown").textContent =
        `下一天将在 ${remaining} 秒后开始`;
      return;
    }

    window.clearInterval(transitionTimer);
    transitionTimer = null;
    $("transitionCountdown").textContent = "早安，打工人。";

    window.setTimeout(() => {
      $("dayTransition").classList.remove("show");

      window.setTimeout(() => {
        $("dayTransition").classList.add("hidden");
        $("gameScreen").classList.remove("hidden");
        continueToNextDay();
      }, 450);
    }, 650);
  }, 1000);
}

/* =========================
   失败与结局
========================= */

function checkDeath() {
  if (state.hp <= 0) return "生命归零";
  if (state.energy <= 0) return "精力耗尽";
  if (state.mental <= 0) return "心理崩溃";
  if (state.hunger >= 100) return "饥饿昏倒";
  if (state.stress >= 100) return "压力爆表";
  if (state.fatigue >= 100) return "过度疲劳";
  return "";
}

function triggerDeath(reason) {
  if (state.gameOver) return;

  state.gameOver = true;
  isHandlingChoice = false;

  document.body.classList.add("game-over-shake");
  $("gameScreen").classList.add("hidden");
  $("nightShift").classList.add("hidden");
  $("dayTransition").classList.add("hidden");
  $("deathScreen").classList.remove("hidden");

  $("deathCause").textContent = reason;
  $("deathDay").textContent = state.day;
  $("deathPerformance").textContent = Math.round(state.performance);
  $("deathNightShift").textContent = state.nightShiftCount;

  const descriptions = {
    "生命归零": [
      "生命归零",
      "你的身体已经无法继续维持这份工作。"
    ],
    "精力耗尽": [
      "精力耗尽",
      "你盯着电脑屏幕，意识逐渐离开了办公室。"
    ],
    "心理崩溃": [
      "心理崩溃",
      "你开始怀疑，究竟是你在工作，还是工作在工作你。"
    ],
    "压力爆表": [
      "压力爆表",
      "所有未读消息同时出现在了你的脑海里。"
    ],
    "过度疲劳": [
      "过度疲劳",
      "你的身体发出最后通告：今天不可能再工作了。"
    ]
  };

  const [title, description] = descriptions[reason] || [
    "打工失败",
    "这次的办公室生存挑战提前结束。"
  ];

  $("deathTitle").textContent = title;
  $("deathDescription").textContent = description;

  localStorage.removeItem(SAVE_KEY);

  window.setTimeout(() => {
    document.body.classList.remove("game-over-shake");
  }, 900);
}

async function showEnding() {
  state.gameOver = true;

  await recordCompletionOncePerBrowser();

  $("gameScreen").classList.add("hidden");
  $("endingScreen").classList.remove("hidden");

  $("endingDay").textContent = state.day;
  $("endingPerformance").textContent = Math.round(state.performance);
  $("endingNightShift").textContent = state.nightShiftCount;

  if (state.performance >= 80) {
    $("endingTitle").textContent = "你成了办公室传奇";
    $("endingDescription").textContent =
      "你不仅活过了五天，还让所有人相信你真的很擅长这份工作。";
  } else if (state.performance >= 55) {
    $("endingTitle").textContent = "你活过了五天";
    $("endingDescription").textContent =
      "你成功走出了办公室。至于下周，那是下周的事情。";
  } else {
    $("endingTitle").textContent = "勉强活过五天";
    $("endingDescription").textContent =
      "你完成了最重要的事情：没有在周五之前倒下。";
  }

  localStorage.removeItem(SAVE_KEY);
  await loadPublicStats();
}

/* =========================
   UI 更新
========================= */

function updateUI() {
  $("dayLabel").textContent = `第 ${state.day} 天`;

  updateStat("hp", state.hp);
  updateStat("energy", state.energy);
  updateStat("mental", state.mental);
  updateStat("stress", state.stress);
  updateStat("hunger", state.hunger);
  updateStat("fatigue", state.fatigue);

  $("performanceValue").textContent = Math.round(state.performance);
  $("moneyValue").textContent = Math.round(state.money);

  renderLog();

  const character = $("character");
  if (!character) return;

  const tired =
    state.energy <= 28 ||
    state.fatigue >= 65 ||
    state.mental <= 28;

  character.classList.toggle("state-tired", tired);
  character.classList.toggle("state-normal", !tired);
}

function updateStat(name, value) {
  const safeValue = clamp(value);
  const valueElement = $(`${name}Value`);
  const barElement = $(`${name}Bar`);

  if (!valueElement || !barElement) return;

  valueElement.textContent = Math.round(safeValue);
  barElement.style.width = `${safeValue}%`;

  if (
    (name === "stress" ||
      name === "hunger" ||
      name === "fatigue") &&
    safeValue >= 75
  ) {
    barElement.style.background = "#ff6574";
  }
}

function renderLog() {
  const list = $("logList");
  if (!list) return;

  list.innerHTML = "";

  state.log
    .slice(-12)
    .reverse()
    .forEach((text) => {
      const line = document.createElement("div");
      line.className = "log-line";
      line.textContent = text;
      list.appendChild(line);
    });
}

function addLog(text) {
  state.log.push(text);

  if (state.log.length > 60) {
    state.log = state.log.slice(-60);
  }

  renderLog();
}

function showToast(message) {
  const toast = $("toast");
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add("show");

  if (toastTimer) {
    window.clearTimeout(toastTimer);
  }

  toastTimer = window.setTimeout(() => {
    toast.classList.remove("show");
  }, 2200);
}

/* =========================
   保存与读取
========================= */

function saveGame() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn("保存游戏失败：", error);
  }
}

function loadGame() {
  const raw = localStorage.getItem(SAVE_KEY);

  if (!raw) {
    showToast("没有找到可继续的存档");
    return false;
  }

  try {
    const saved = JSON.parse(raw);

    Object.keys(state).forEach((key) => {
      if (saved[key] !== undefined) {
        state[key] = saved[key];
      }
    });

    if (!Array.isArray(state.eventHistory)) {
      state.eventHistory = [];
    }

    if (!Array.isArray(state.log)) {
      state.log = [];
    }

    if (!state.flags || typeof state.flags !== "object") {
      state.flags = {
        hadLunch: false,
        secretRoom: false
      };
    }

    state.flags.hadLunch = Boolean(state.flags.hadLunch);
    state.flags.secretRoom = Boolean(state.flags.secretRoom);

    if (!Array.isArray(state.eventsToday)) {
      state.eventsToday = [];
    }

    if (!Number.isFinite(Number(state.skippedLunch))) {
      state.skippedLunch = 0;
    }

    [
      "day",
      "eventIndex",
      "hp",
      "hunger",
      "energy",
      "stress",
      "mental",
      "performance",
      "money",
      "fatigue",
      "clues",
      "socialCount",
      "restCount",
      "workCount",
      "skippedLunch",
      "overtimeDays",
      "nightShiftCount"
    ].forEach((key) => {
      const value = Number(state[key]);
      state[key] = Number.isFinite(value) ? value : 0;
    });

    state.eventsToday = state.eventsToday
      .map((event) => {
        const id = typeof event === "string"
          ? event
          : event && event.id;

        return EVENTS.find((item) => item.id === id);
      })
      .filter(Boolean);

    state.gameOver = false;
    return true;
  } catch (error) {
    console.error("读取存档失败：", error);
    localStorage.removeItem(SAVE_KEY);
    showToast("存档已损坏，无法继续");
    return false;
  }
}

function checkSavedGame() {
  const continueButton = $("continueButton");
  if (!continueButton) return;

  const hasSave = Boolean(localStorage.getItem(SAVE_KEY));
  continueButton.classList.toggle("hidden", !hasSave);
}

/* =========================
   页面离开前保存
========================= */

window.addEventListener("beforeunload", () => {
  const gameScreen = $("gameScreen");

  if (
    !state.gameOver &&
    gameScreen &&
    !gameScreen.classList.contains("hidden")
  ) {
    saveGame();
  }
});

/* =========================
   删除旧版存档的调试方法
========================= */

window.clearOfficeSave = function() {
  localStorage.removeItem(SAVE_KEY);
  localStorage.removeItem("officeSurvivalSave");
  window.location.reload();
};