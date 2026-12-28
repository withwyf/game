# 火柴人大乱斗 v3 · 开发与升级参考

本文面向后续人工或 AI 开发，记录当前实现、规则基线、扩展入口和验收方法。玩家操作见 [README.md](./README.md)。代码是最终事实来源；修改相应功能时同步更新本文，不将升级建议当作已实现功能。

## 1. 快速接手

- 当前是纯前端、离线可运行的 Phaser 3 游戏，本地引擎版本按 README 标注为 3.90。
- 逻辑分辨率为 `1280 × 720`，使用 `Phaser.Scale.FIT` 和 `CENTER_BOTH` 适配窗口。
- 自定义战斗物理，不使用 Phaser Arcade/Matter；Phaser 负责渲染、场景和鼠标交互。
- 无 `package.json`、构建步骤、后端 API、数据库或联网对战；不要直接套用 `npm install` / `npm run dev`。
- 核心约束：场景、姿势、特效、镜头升级不得暗中改变伤害、命中、冷却、击退、AI、礼物、巨大化或胜负规则。
- 接手顺序：本文 → 需求涉及的源文件 → `_smoke_test.js` → 小范围修改 → 自动回归 → 按风险进行浏览器验收。

### 运行

保持整个项目目录完整，用支持 WebGL 的 Chrome / Edge 打开 `index.html`；也可使用静态服务器。硬件加速需可用，LOW 也不是 Canvas 渲染降级模式。

如果本机已安装 Python，可在项目根目录执行以下可选命令，然后访问 `http://127.0.0.1:8080`：

```powershell
python -m http.server 8080 --bind 127.0.0.1
```

服务器仅用于开发访问，并非项目依赖。引擎来自 `vendor/phaser.min.js`，分发时同时保留 `vendor/LICENSE.md`。音效和语音依赖浏览器/系统能力，首次点击或按键后初始化音频。

## 2. 文件与依赖

| 文件 | 职责 | 主要入口 |
| --- | --- | --- |
| [index.html](./index.html) | 页面、错误提示、脚本加载 | `#game`、`#boot-error` |
| [core.js](./core.js) | 规则、输入、音效、物理、AI、状态、胜场存储 | `Player`、`Gift`、`step`、`update`、`WEAPONS`、`LEVELS` |
| [rig.js](./rig.js) | 骨架计算、IK、姿态平滑、残影/刀光历史 | `makeRig`、`rigIK`、`rigPose`、`rigTick` |
| [art.js](./art.js) | Canvas 2D 静态场景和零件贴图 | `ART_LAYERS`、`ART`、`STAGE_DECO`、`PARTS`、`paintLayer`、`paintWeapon` |
| [view.js](./view.js) | Phaser 世界/HUD、动态场景、事件表现、镜头、后处理 | `WorldScene`、`HudScene`、`Brush`、`BattlePostFX` |
| [_smoke_test.js](./_smoke_test.js) | Node 规则/姿态/表现层回归 | 完整测试、`SMOKE_VISUAL_ONLY` |
| [README.md](./README.md) | 玩家运行、操作、玩法说明 | 面向玩家 |
| `vendor/phaser.min.js` / [vendor/LICENSE.md](./vendor/LICENSE.md) | 本地 Phaser 引擎及 MIT 许可 | 不手工修改压缩引擎 |

固定加载顺序：

```text
vendor/phaser.min.js → core.js → rig.js → art.js → view.js
```

这是普通 script 共享全局词法作用域的项目，不是 ES Modules。顶层 `let` / `const` 不一定是 `window` 属性；不要用 `window.players` 等假定读取状态。`rig.js`、`art.js` 会使用 core 的常量/辅助函数，`view.js` 使用前三层的状态与资源。

Phaser 启动配置关闭引擎音频和键盘管理：音效用 core 的 Web Audio，键盘用 core 的事件监听；HUD 菜单和 FX 按钮用 Phaser pointer 事件。升级时避免重复注册输入或双重播放音效。

## 3. 状态、数据与时间

### 核心数据

- `players = [P1, P2]`，双方以 `opp` 互相引用；`Player.idx` 用于关联表现状态。
- `Player`：`x/y/vx/vy/facing`、`onGround/plat/jumps`、`hp/dispHp`、`weapon/ammo/broken`、`cd/anim/animMax/animType`、`hitT/pendW`、`hurt/stun/dead`、`scale/giant/growT/giantT/shrinkT` 等。
- `x/y` 原点在角色脚底；`top` 是 getter：`y - 92 * scale`。身体半宽为 `16 * scale`。
- `pendW` 是 `WEAPONS` 配置对象引用，不是武器字符串。事件检测会使用对象身份。
- `gifts`、`projectiles`、`particles`、`floaters` 是核心数组；部分更新会直接替换数组，不要长期持有旧数组引用。
- core 的 `particles` 不参与碰撞，但包含命中/爆炸的视觉证据；view 的 `vfx/shells/bolts/decals` 则是额外演出缓存。

### 状态机

```text
menu --startGame(1/2)--> countdown --倒计时结束--> fight
fight --至少一人死亡--> ko --计时结束、round++--> countdown
非菜单状态 --暂停后 M--> menu
```

`paused` 是独立标志，不是另一种 `state`。`newRound()` 按 `round - 1` 选择循环关卡并重置场地；`resetField()` 重置角色和临时对象，不清空胜场。

### 固定步长与时钟边界

`WorldScene.update()` 累加 `min(100, delta)`，每满足 `STEP_MS = 1000 / 60` 调用一次 `step()`。正常有效逻辑帧中的关键顺序：

```text
采样旧显示运动 → step()
→ detectCombatEvents(true)：确认真实起手/变式 → rigTick → 生成事件特效/保存快照
→ captureMotion
→ tickVisualSystems / tickScarves / tickStageActors
渲染帧末：buildLevel（需要时）→ 后处理开关 → updateCinema → updateCamera → draw
```

- core 的冷却、攻击动画、巨大化等以有效逻辑更新计数；本文的秒数只表示正常 60 Hz、无暂停/停顿时的近似时间。
- `step()` 先推进 `frame` 并处理按键；`freeze > 0` 时先递减并跳过 `update()`。
- KO 设置 `slow = 50`，期间每 3 个固定步才运行一次 `update()`；不要再对整个游戏设 `timeScale`，以免二次减速。
- KO 结算计时 `stateT = 220`、开局倒计时 `180`；停顿/减速会影响墙钟时间，不能简单将 KO 换局时间写成 `220 / 60` 秒。
- 暂停时战斗、额外视觉系统、KO 镜头和镜头位置不推进；但 `frame`、core 的部分装饰/粒子更新仍可能推进，Shader 的 `uTime` 来自引擎时间。不要把现状描述成“所有动画绝对静止”。

## 4. 战斗规则基线

以下为当前规则，不是可随视觉升级调整的参数。改变规则需单独确认需求并更新相关测试。

### 通用规则

- 每人初始 `100 HP`，医疗包回复 `40`，不超过 `100`。
- 支持二段跳、从非 solid 平台下落；地面 `GROUND_Y = 660`，平台由 `LEVELS.plats` 生成，厚度 `14`。
- 贴边自动朝场地中间转身；近战动画进行中不强制改变朝向。
- 按住攻击键，在冷却允许时连续攻击；三式循环不增加新按键或连击规则。
- 受击设置击退、硬直、停顿，并清除待执行近战；不得靠姿态补发已中断命中。
- 武器次数耗尽先标记 `broken`，动画结束后才换回拳头；最后一击/最后一发仍须正常表现。
- 单方死亡：胜者胜场加一且保存一次；双 KO 为平局、不加分；之后自动换关。

### 武器数值

单位：冷却/动画/命中为逻辑帧，范围/半径为逻辑坐标；速度按逻辑帧计。

| key | 类型 | 基础伤害 | cd | range | 动画 / 命中延迟 | 次数 | 其他关键配置 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `fist` | melee | 7 | 24 | 80 | 20 / 6 | 无限 | knock 9 |
| `sword` | melee | 16 | 24 | 88 | 14 / 5 | 16 | knock 10 |
| `hammer` | melee | 28 | 46 | 84 | 24 / 12 | 8 | knock 21；持有时移动上限 5.2 |
| `pistol` | gun | 8 | 14 | — | 8 / 发射即生成弹丸 | 14 | speed 19，spread .03，count 1，knock 4，recoil 1 |
| `shotgun` | gun | 每颗 6 | 42 | — | 8 / 发射即生成弹丸 | 6 | speed 17，spread .22，count 6，knock 5，recoil 6 |
| `rocket` | rocket | 最高 34 | 65 | — | 12 / 发射即生成弹丸 | 3 | 初始 speed 9，radius 120，knock 22，recoil 7 |
| `grenade` | grenade | 最高 30 | 40 | — | 16 / 投掷即生成弹丸 | 4 | radius 110，knock 18，timer 85 |

拳头命中使用 `getPunchPose()` + `sweptBody()`，不是仅检查表格的 range。剑/锤使用 core 的距离与朝向判断；视觉刀光不参与碰撞。子弹/火箭使用扫掠身体检测；手雷使用既有弹跳、碰人和倒计时规则。

爆炸伤害按与爆心距离衰减并取整；对发射者自伤减半，自己的巨大化重击加成不用于自伤。

### 礼物与巨大化

- 普通礼物最多同时 3 个；落地后 `900` 有效更新无人拾取则消失。
- `GIFT_TABLE` 是加权抽样，不是百分比：sword 18、hammer 11、pistol 18、shotgun 14、rocket 8、grenade 12、medkit 9。
- 开局 `giftTimer = 90`，后续间隔为 `[220, 400)` 的随机整数；每局第 2 或第 3 个投放计数触发高级礼物。普通礼物容量限制不应误改此计数机制。
- 高级礼物更大，内容固定 `giant`，落地不会过期；每局最多一个，短局可能等不到投放。
- 变大 `GROW_TIME = 150`，维持 `GIANT_TIME = 480`，变小 `150`；正常约 `2.5 + 8 + 2.5` 秒。变大/变小均分 `GROW_STEPS = 5` 次脉冲，目标体型 `GIANT_SCALE = 1.5`。
- 变大和维持期间有重击加成；开始变小即结束。第一个有效重击至少 `POWER_FIRST_HIT = 50`，第二个可 KO。
- `attackSeq/powerId/powerHits` 去重同一次攻击：霰弹枪多颗弹丸不能算多次重击。升级特效不能写入这些字段。

### 胜场存储

`localStorage` key 为 `stickfight_wins`，JSON 数组 `[P1.wins, P2.wins]`。当前只存胜场，不存关卡、武器、模式、FX 档位或完整进度。读取/写入失败被捕获，游戏继续运行；`R` 在菜单清空并保存战绩。迁移存储时须兼容旧 key/格式；不同 origin 的战绩不保证共享。

## 5. 关卡与美术

关卡依次循环：

| 名称 | grav | slip | grip | 氛围类型 |
| --- | --- | --- | --- | --- |
| Forest | .7 | .76 | 1.2 | leaf |
| Meadow | .7 | .76 | 1.2 | petal |
| Snowfield | .7 | .965 | .42 | snow |
| Space | .42 | .76 | 1.2 | meteor |
| Desert | .7 | .76 | 1.2 | sand |
| Volcano | .7 | .76 | 1.2 | ember |
| Neon City | .7 | .76 | 1.2 | rain |
| Storm Temple | .7 | .76 | 1.2 | storm |

`LEVELS` 定义 `name/tip/grav/slip/grip/cloud/ground/plat/ambient/plats`；`plats` 为 `[x, y, width]` 数组。真实布局以 core 为准；视差背景中的建筑不能当碰撞平台。

| 层 | scroll factor | depth |
| --- | --- | --- |
| sky | 0 | -60 |
| far | .25 | -50 |
| mid | .55 | -40 |
| near | .85 | -30 |
| stage | 1 | -20 |
| front | 1.2 | 50 |

- `ART_M = 80` 扩大贴图边界，避免震屏/平移露边。
- `ART[name]` 负责非 stage 层；`stage` 统一由 `paintStage()` 按真实 `PLATFORMS` 绘制，装饰来自 `STAGE_DECO[name].ground/under/top`。
- `paintLayer()` 在换关时重绘；零件 `PARTS` 在场景创建时经 `bakePart()` 预烘焙，记录原点及分辨率到 `PART_META`。
- 动态场景入口为 `initStageActors()`、`tickStageActors()`、`drawStageActors()`；雨水花、雷暴闪光、飞车、蝴蝶等没有伤害。
- `Brush` 复用 Image 池，`begin/end` 管理当前可见对象；发光使用加法混合。不要每帧重新烘焙场景或反复创建相同贴图。

## 6. 角色姿态与同武器三式

### 姿态约束

`rigPose(p, rig, false)` 是只读绘制入口；`rigTick()` 每个有效逻辑帧推进一次平滑量和历史，并内部调用 `rigPose(..., true)`。

局部坐标原点为脚底，x 沿面向方向，y 向下；输出为世界坐标，已含左右镜像和 scale。腿骨为 `23 + 23`，非拳头前臂和后臂为 `18 + 17`，均乘 scale。

徒手仍使用 core 的 `fist` 配置和 `getPunchPose()` 判定，不新增踢击武器或伤害。前两式的肩膀和拳头保持精确判定坐标，实际 `armF` 末端等于 `hand`；肘部只作适度显示变化。第三式 `kick` 为侧踢：双手护脸、提膝后踢出并收腿，`legA` 是踢腿、`legB` 是支撑腿，两节腿骨仍为 `23 + 23`。接触保持阶段（第 6–9 帧）踢脚精确对齐原拳头判定点，蓄力/收腿阶段按踢击姿态过渡；镜像、跑动、空中、落地下蹲和巨大化均不得移动真实命中判定。

`strike` 为当前可见的攻击端点：拳击时等于 `hand`，侧踢时等于 `legA` 末端；徒手攻击光效和速度线使用 `strike`，不能在护拳手上留下假拳头。`armF` 仍是前臂链，但侧踢时承担护拳动作；`armB` 是后臂链。`punchRear` 仅让第二式换手拳的前臂画在远侧、后臂画在近侧，不改变判定。

刀光骨架的剑 `base=along(8)`、`tip=along(56)`，锤 `tip=along(52)`；base 到 tip 分别为 `48 * scale` 和 `44 * scale`，不是 core 的命中 range。换姿势不得通过拉长武器改变观感与判定的对应关系。

### 三式序列

- `WorldScene.attackStyles[i] = { counts: {}, key: null, variant: 0, serial: 0 }`，每名角色各一份。
- `startAttackStyle(i, key)` 读取该武器累计次数，取 `count % 3`，再递增次数和 serial，写入 rig 的 `attackWeapon/attackVariant/attackSerial`，清除旧刀光。
- 序列为 `0 → 1 → 2 → 0`。双方不共用计数；同一个人不同武器也不共用。
- 仅实际起手推进：近战比较 `pendW/hitT/anim/cd`，远程比较新投射物或弹药减少。不能按每帧、每次 keydown 或每次绘制递增。
- 切装备但没攻击只清理当前姿态/拖尾；再次切回该武器继续它自己的计数。已起手后被打断不补发下一式，也不回滚已记录起手。
- 新局、进入倒计时和菜单重置全部序列。暂停不推进；LOW 保留三式。
- 起手变式必须先确定，再 `rigTick()`；反序会让首帧和刀光沿用上一招。

当前徒手为直拳/换手拳/侧踢：直拳伸臂并配水平速度线；换手拳由远侧手出击，适度转髋并配斜向速度线；侧踢提膝、踢出、收腿，双手护脸，速度线和攻击光团跟随踢脚。LOW 保留拳脚轮廓、手臂层次和基本速度线，不扩展攻击范围。剑为下劈/上撩/横斩；锤改变挥砸角度，枪械改变后坐/扶握/下蹲，手雷改变显示投掷角度。真实弹道和伤害不随式变化。

颜色入口为 `ATTACK_COLORS` / `attackColor()`；`WEAPON_FX` 只配置演出颜色/尺寸。`weaponImpact()` 给不同式生成弧光、射线、星芒和锤电弧。

## 7. 战斗特效事件与生命周期

`detectCombatEvents()` 比较 `prevP`、`prevProjs` 与更新后状态，追加演出而不调用 `damage/attack/meleeHit/explode`。

| 事件 | 证据 / 入口 | 重要边界 |
| --- | --- | --- |
| 起手、射击 | 新 pendW/计时变化、新投射物或弹药减少 | 最后一发、同帧生成又消失也不能漏；一次只推进一式 |
| 近战命中 | core 的真实 `impact` 粒子，结合挥动者和受害者 HP 下降 | `seenImpacts` 去重；挥空只出 swing 演出 |
| 子弹命中 | 已死亡真实子弹接触点、受击状态、同帧真实 spark | 出界消失不能当命中；`seenBulletSparks` 去重 |
| 爆炸 | core 的真实爆炸 ring | `seenExplosions` 去重；不能只看上一帧弹丸消失 |
| 手雷反弹 | 真实 vx/vy 反转 | 不重算碰撞，不提前引爆 |
| 回血、跳跃、落地 | HP 上升、jumps 增加、onGround/vy 变化 | 不添加治疗或跳跃次数 |
| 锤击裂纹/爆炸焦痕 | 真实平台位置 | 空中挥锤不画悬空裂纹；贴花无伤害 |

`projectileFX` 是以真实投射物为 key 的 `WeakMap`，值为 `{ weapon, variant, trail, ticks }`，首次记录发射时变式，后续不能被新攻击覆盖。轨迹 HIGH 最多 10 点、LOW 4 点；换局重建缓存，`prevProjs` 也要清空。

当前武器来源推断有明确耦合：bullet 用 `dmg` 区分 pistol/shotgun，近战 impact 用颜色区分剑/锤/拳，爆炸 ring 用半径区分 rocket/grenade。新增武器或调整这些字段时必须同步来源识别和回归，不能假定现有推断对任意武器都适用。

`HUD_EVENTS.combo[i]` 实际表示第 i 个受害者在短时间内的受击次数，界面文案为 `HITS TAKEN`；它既不是攻击方连击，也不影响伤害。

### 性能与资源

- `spawnVfx()` 的新增粒子入池上限为 HIGH 220 / LOW 60；切档位不等于即时把已有 HIGH 粒子全部截断。
- 弹壳新增上限 48；贴花更新后只保留最近 24 个；core 粒子更新后上限 900。
- rig 残影最多 5 份，刀光片段按 age 淘汰。
- 浮字在累计创建约 160 个后优先复用闲置对象，但不是绝对硬上限；`Brush.pool` 也按历史峰值保留。
- LOW 关闭 PostFX 并减少额外演出；不能删减逻辑更新、投射物或命中。
- 无已建立的统一 FPS/内存基准；对象数量断言不能代替 GPU 性能和长时内存分析。

## 8. KO 电影镜头

core 负责死亡、胜场、`slow/freeze/stateT`、换局；view 负责特写、死亡显示插值、黑边、去饱和与闪帧。两者不可互相代替。

- 首次进入 KO 创建 `koCinema = { victim, elapsed: 0, strength: 0 }`。
- `updateCinema()` 以显示毫秒计时，elapsed 最多 `1800 ms`；180 ms 推入，750 ms 后进入 1050 ms 退出段，强度用 `easeOut` 曲线。不是额外延长 KO 逻辑状态。
- `renderFighter()` 仅在 HIGH + KO + 死亡时，对已有运动快照插值 `x/y/deathRot/tumble`；保持 Player 原型以保留 `top` getter，不预测位置、不回写真实玩家。
- `captureMotion()` 的插值跨度为正常 `STEP_MS` 或原减速时 `3 * STEP_MS`。
- `updateCamera()` 单 KO 聚焦受害者，近景 zoom 约 1.42–1.78，按体型调整；双 KO 保留双方构图。
- HIGH 下 KO 初期额外 VFX 按 1/3 速度推进，与原减速配合；不是物理时间缩放。
- HUD 前 650 ms 显示 `FINAL IMPACT` 并暂避中央 KO/赢家文字；黑边高度为 `26 + strength * 18`。
- 暂停不推进电影计时或镜头；LOW 令特写 strength 为 0、禁用显示插值/黑边/PostFX，但保留原 KO 规则与基础镜头。
- 自动退出特写；返回菜单/换局清理 movie、motion、轨迹与特效，防止下一局残留。后处理注册失败允许无 PostFX 继续，不意味着无 WebGL 也能正常运行。

## 9. 常见升级的修改地图

### 只改场景外观

修改 `ART` / `STAGE_DECO`，动态元素改 World 的 stage actor 方法，必要时新增 `PARTS`。不改 `PLATFORMS`、重力或伤害；前景避免遮挡角色和礼物。

### 新增主题关卡

1. 在 `LEVELS` 注册完整配置和平台布局；标准手感主题沿用 `.7/.76/1.2`，名称与美术 key 完全一致。
2. 添加 `ART[name]` 非 stage 层、`STAGE_DECO[name]` 装饰、`STAGE_DUST_COL[name]`。
3. 需要新氛围 kind 时补 `spawnAmbient()` 和 `drawAmbient()`；只添加装饰，不添加碰撞。
4. 需要动态对象时补 `initStageActors/tickStageActors/drawStageActors`，通过 `buildLevel()` 生命周期清理。
5. 更新 README、测试中的关卡预期和 `HudScene.buildMenu()` 的关卡数量文案；验证整轮循环、所有平台的 AI 礼物路线和镜头边缘。

平台布局会影响移动与 AI 可达性；“纯主题扩展”不等于任意布局都不需规则回归。

### 调整三式姿态或武器特效

姿态改 `rigPose()` 对应分支，颜色/轨迹/命中特效改 view。保留原 hit/cd/anim、徒手接触点、骨长、武器锚点和弹道。徒手从拳击换成踢击时要同时维护 `strike`、实际踢腿末端、护拳手和攻击光效的对应关系；不能只换特效名称或用拉长腿骨扩大触达。若扩展到超过三式，需要同步所有 `% 3`、颜色数组、姿态分支和测试预期。

### 调整 KO 演出

优先改 `updateCinema/updateCamera/renderFighter` 和 HUD closeup/letterbox。不得改 `damage()`、`stateT`、`slow`、胜场逻辑或引擎整体时间缩放。验证双 KO、巨大化、暂停、LOW 和下一局清理。

### 新增武器或改平衡（需单独授权规则变化）

涉及 `WEAPONS/GIFT_TABLE`、Player 攻击/弹道/爆炸、AI、rig、`paintWeapon/PARTS`、HUD、`WEAPON_FX/ATTACK_COLORS/projectileWeapon` 和命中归属识别。新增纯显示轨迹不必新增逻辑武器；真实新武器不是表现层小改。

### 重构或引擎升级

保持逻辑独立可测，先建立基线再拆模块；若改加载方式，同时改 `index.html` 和测试拼接入口。升级 Phaser 要检查 PostFX 注册、CanvasTexture refresh、Image 池、Graphics 混合模式、缩放和 pointer 交互，保留许可。不把重构与规则调整混在同一变更中。

## 10. 测试、验收与排错

### 自动化命令

在项目根目录运行，需可用的 Node.js，无需安装 npm 包：

```powershell
node --check core.js
node --check rig.js
node --check art.js
node --check view.js
node --check _smoke_test.js
node _smoke_test.js
```

只运行表现层替身回归（不替代完整回归）：

```powershell
node -e "process.env.SMOKE_VISUAL_ONLY='1';require('./_smoke_test.js')"
```

Windows PowerShell 5.1 不支持 `&&`；逐条运行并检查退出码，或用 `;` 分隔。仅看最后命令成功不能证明之前的语法检查都成功。

测试通过 `new Function` 拼接源文件和浏览器/Phaser 替身，测试暴露的辅助接口不是游戏公开 API。主要覆盖：

- 拳头时序、精确坐标、左右朝向、移动、落地、巨大化、挥空与中断；骨长和武器长度。
- 贴边转向、八关循环、英文胜负播报调用、高级礼物与巨大化重击、所有平台的 AI 路线。
- 60000 固定步长跑；随机过程会让胜场/局数不同，不将某次数字写成固定验收值。
- 只读渲染、资源数量、真实近战/弹道/爆炸事件、最后一发、同帧命中、延迟命中、反弹与去重。
- KO 特写/显示副本/暂停/LOW/换局与一次结算；七种武器三式、双方独立计数、切装备、投射物保存变式。
- 徒手实际手/踢脚与 `strike` 对齐；侧踢接触点在第 6–9 帧保持原判定位置。HIGH/LOW × 两朝向 × 普通/1.5 倍体型覆盖换手层次、踢腿高度、支撑脚落地、护拳手无攻击光团和脚部速度线；另验证提膝/踢出/收腿、空中/落地/受击残留、骨长及中断后恢复。姿态 JSON 不同或颜色不同不能单独证明肉眼可辨。

### 浏览器验收清单

Node 替身不会编译 Shader、执行 GPU 绘制、听到真实音效或证明画面美观。涉及表现/引擎/输入升级后，应在实际浏览器中确认：

- [ ] 启动无引擎/Shader/资源加载错误，检查 console 和 network。
- [ ] 单/双人模式、两套键盘、按住攻击、二段跳、平台下落、贴边转向正常。
- [ ] 各武器三式可辨、左右镜像正确，无断肢/刀光串招；挥空与命中特效区分明确。
- [ ] 最后一发、贴脸命中、远距离旧弹丸、手雷反弹和火箭自伤归属正确。
- [ ] 单/双 KO、巨大化 KO、暂停/继续、自动拉回及下一局均无残留/重复胜场。
- [ ] 八关平台对齐、前景不挡操作、震屏不露边；不同窗口比例下 HUD/按钮可用。
- [ ] HIGH/LOW 切换、菜单返回、窗口失焦、战绩刷新保存正常。
- [ ] 首次交互后音效可听，语音在系统支持时可用；连续多局检查帧率与内存趋势。

### 已验证基线与限制

最新拳脚调整后，五个 JS 文件语法检查和完整 `node _smoke_test.js` 已通过，包含 60000 步长跑、拳/拳/踢三式、原命中时序/伤害、踢脚锚点、护拳光效隔离、骨长、提膝收腿及中断回归。

最新侧踢在本地浏览器中显式提交真实 WebGL 帧，截图确认 HIGH 普通体型与 LOW 左朝向 1.5 倍体型的踢脚、护拳手及速度线。另以实际键盘按住 F、手动推进固定逻辑步，记录 `0 → 1 → 2 → 0`、`kick = false/false/true/false`，第三式踢脚等于攻击端点，挥空不附加伤害。本轮正常实时循环等待超时，观测引擎约 1 FPS，不能将固定步验证当作实际实时流畅度验收；仍需在正常设备上确认连续动作手感。结束已释放按键、刷新回菜单并恢复正常循环，测试没有进行 KO 或保存战绩。这是拳脚专项验收，不代表其他武器、KO、音效或跨设备性能都已重新验证。

当前仍没有真实 WebGL 自动化、跨设备性能基准、联网或触屏输入方案。浏览器/音效兼容性需实际验证；纯 Node 的语音测试只证明调用内容。

### 排错提示

| 症状 | 优先检查 |
| --- | --- |
| 黑屏 / Phaser failed to load | 引擎路径、目录完整性、WebGL/硬件加速、console |
| 特效有了但不命中 | 分开检查 core 判定与 view 演出；不要扩大碰撞“修复”画面 |
| 连续徒手攻击看起来一样或踢击仍像拳 | 先检查实际起手的 variant 和 kick 序列，再比较踢腿、护拳层次及 strike 光效；不能只检查姿态 JSON 或颜色 |
| 截图声称攻击却显示待机 | 用 game.loop.stop() 真正停止循环，显式提交 WebGL 绘制并核对图中的伸拳阶段；仅设置 loop.running=false 不足以冻结画面 |
| 首帧姿态/刀光串招 | 起手确定是否在 rigTick 之前，旧 trail 是否清空 |
| 切回武器漏下一式 | pendW 对象变化是否被识别；不能只比较数值递增 |
| 同帧枪口或爆炸漏出 | 弹药减少与真实 spark/ring 的补充检测 |
| 旧弹丸颜色随新招变化 | projectileFX 是否只在首次记录 variant |
| 测试序列被清空 | 辅助场景 prevRound 必须对齐当前 round，不固定为 1 |
| 手雷反弹测试失败 | 对手是否先挡住投掷路径导致真实爆炸 |
| Graphics.fillStyle 不是函数 | Canvas context 替身会被赋值污染；Graphics 应用独立替身 |
| KO 后下一局镜头残留 | detectCombatEvents 的菜单/倒计时/round 清理入口 |

## 11. 后续开发交接约定

1. 先标明需求是表现升级还是规则变化，列出要保留的基线。
2. 定位完整修改面，优先编辑现有分层；不把伤害判定放进 rig/art/view。
3. 保留复现输入/状态、增加针对性回归，再跑完整测试；按需做浏览器验收。
4. 同步玩家可见变化到 README，架构/入口/规则/测试变化到本文。
5. 交接说明列出修改文件、验证命令、结果、未验证项和已知限制；不用“测试通过”代替浏览器画面确认。

可向后续开发助手提供以下任务约束，再附具体需求：

> 基于 DEVELOPMENT.md 和当前代码继续升级。默认只改表现，不改变战斗规则；保持拳头精确判定、每人每武器序列、旧投射物变式与 KO 一次结算。修改前核实相关入口，修改后完整回归并明确浏览器验收情况。未完成工作从已有结果继续，不重复已完成修改。
