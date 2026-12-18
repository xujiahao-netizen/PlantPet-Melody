/**
 * 轻量物理：spring-damper 弹簧阻尼 + 拖拽惯性 + 弹性回弹 + 地面重力 + 屏幕边缘吸附。
 * 不引入重型物理引擎，纯数学实现，帧率无关（固定步长积分）。
 *
 * 坐标说明：所有坐标是宠物窗口内的相对坐标（0,0 左上），
 * 窗口在屏幕上的绝对位移由主进程 petWindow 的 setPosition 处理。
 */

export interface Vec2 { x: number; y: number }

export interface PhysicsConfig {
  gravity: number
  bounce: number
  friction: number
  springK: number
  damping: number
  edgeMagnet: number
}

export class PetPhysics {
  /** 当前位置（相对窗口左上） */
  pos: Vec2
  /** 速度 */
  vel: Vec2 = { x: 0, y: 0 }
  /** 弹簧目标（拖拽时=鼠标位置松手后的落点；平时=地面锚点） */
  target: Vec2
  /** 正在被拖拽 */
  dragging = false
  /** 眩晕（被快速甩动后叶片旋转） */
  dizzy = 0

  private groundY: number
  private width: number
  private height: number
  private cfg: PhysicsConfig
  private dragOffset: Vec2 = { x: 0, y: 0 }

  constructor(width: number, height: number, cfg: PhysicsConfig) {
    this.width = width
    this.height = height
    this.groundY = height - 40
    this.pos = { x: width / 2, y: this.groundY }
    this.target = { x: this.pos.x, y: this.groundY }
    this.cfg = cfg
  }

  /** 开始拖拽：记录鼠标与宠物的偏移 */
  startDrag(mouseX: number, mouseY: number): void {
    this.dragging = true
    this.dragOffset = { x: mouseX - this.pos.x, y: mouseY - this.pos.y }
    this.vel = { x: 0, y: 0 }
  }

  /** 拖拽中：位置直接跟随鼠标，同时用位移差估算速度（用于甩动惯性） */
  moveDrag(mouseX: number, mouseY: number, dtMs: number): void {
    if (!this.dragging) return
    const nx = mouseX - this.dragOffset.x
    const ny = mouseY - this.dragOffset.y
    if (dtMs > 0) {
      this.vel.x = (nx - this.pos.x) / (dtMs / 16.67)
      this.vel.y = (ny - this.pos.y) / (dtMs / 16.67)
      // 快速甩动触发眩晕
      const speed = Math.hypot(this.vel.x, this.vel.y)
      if (speed > 18) this.dizzy = Math.min(1, this.dizzy + speed / 60)
    }
    this.pos.x = nx
    this.pos.y = ny
  }

  /** 拖拽中记录速度（窗口由主进程移动，宠物相对窗口位置不变，只记录速度用于甩动眩晕） */
  noteDragVelocity(vx: number, vy: number): void {
    this.vel.x = vx
    this.vel.y = vy
    const speed = Math.hypot(vx, vy)
    if (speed > 14) this.dizzy = Math.min(1, this.dizzy + speed / 70)
  }

  /** 松手：保留惯性，随后由重力与弹簧接管 */
  endDrag(): void {
    this.dragging = false
    this.target = { x: this.pos.x, y: this.groundY }
  }

  /** 喂水/互动：给一个向上的小跳 */
  hop(power = 8): void {
    this.vel.y = -power
    this.dizzy = 0
  }

  /** 固定步长更新 */
  step(dtMs: number): void {
    const dt = Math.min(dtMs, 34) / 16.67 // 归一化到 60fps 步长，并夹住卡帧
    if (this.dragging) {
      this.dizzy *= Math.pow(0.94, dt)
      return
    }

    // 眩晕缓慢恢复
    this.dizzy *= Math.pow(0.93, dt)

    // 水平方向：弹簧拉回锚点 + 阻尼
    const ax = (this.target.x - this.pos.x) * this.cfg.springK
    this.vel.x = (this.vel.x + ax * dt) * Math.pow(this.cfg.friction, dt)
    this.pos.x += this.vel.x * dt

    // 竖直方向：重力 + 弹性落地
    this.vel.y += this.cfg.gravity * dt
    this.pos.y += this.vel.y * dt
    if (this.pos.y >= this.groundY) {
      this.pos.y = this.groundY
      if (Math.abs(this.vel.y) > 0.6) {
        this.vel.y = -this.vel.y * this.cfg.bounce
      } else {
        this.vel.y = 0
      }
    }

    // 水平边界碰撞
    const margin = 24
    if (this.pos.x < margin) {
      this.pos.x = margin
      this.vel.x = Math.abs(this.vel.x) * this.cfg.bounce
    } else if (this.pos.x > this.width - margin) {
      this.pos.x = this.width - margin
      this.vel.x = -Math.abs(this.vel.x) * this.cfg.bounce
    }

    // 边缘吸附：靠近左右边缘时被轻轻吸住（模拟趴在窗沿）
    if (this.pos.x < margin + this.cfg.edgeMagnet && Math.abs(this.vel.x) < 0.4) {
      this.pos.x += (margin - this.pos.x) * 0.1 * dt
    }
  }

  /** 自主散步：随机给一个水平速度（由状态机 walk 状态定时触发） */
  wander(): void {
    const dir = Math.random() < 0.5 ? -1 : 1
    this.vel.x += dir * (1.2 + Math.random())
    this.target.x = this.width / 2
  }
}
