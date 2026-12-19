import type { LucideIcon } from 'lucide-react'
import {
  Bell, CircleCheck, CircleX, ClipboardCheck, FilePenLine, GitFork, Play, Settings,
  Square, UserRound, UsersRound, Database, Mail, Clock3, Send, Zap,
} from 'lucide-react'

export type Point = { x: number; y: number }
export type Size = { width: number; height: number }
export type View = Point & { zoom: number }
export const sides = ['top', 'right', 'bottom', 'left'] as const
export type Side = typeof sides[number]
export type Route = 'elbow' | 'line' | 'curve' | 'arc'
export type Port = { node: string; side: Side }
export type Endpoint = Port | Point
export type FlowEdge = {
  id: string
  from: Endpoint
  to: Endpoint
  label: string
  route: Route
  bend?: number
  color: Color
  dashed: boolean
  arrow: boolean
}

export const colors = {
  gray:   { name: '灰色', fill: '#ffffff', border: '#8290a6', ink: '#27344b', accent: '#54647b' },
  blue:   { name: '蓝色', fill: '#eaf2ff', border: '#6799f9', ink: '#1c428b', accent: '#326fe0' },
  green:  { name: '绿色', fill: '#e2f8ed', border: '#43bd8c', ink: '#116143', accent: '#169b68' },
  amber:  { name: '橙色', fill: '#fff3d8', border: '#efaf3a', ink: '#844709', accent: '#d18512' },
  purple: { name: '紫色', fill: '#f1ebff', border: '#a48aee', ink: '#5635a4', accent: '#8454de' },
  red:    { name: '红色', fill: '#ffebee', border: '#f18391', ink: '#9c3045', accent: '#e45068' },
  cyan:   { name: '青色', fill: '#e0f7fb', border: '#40b7cd', ink: '#126379', accent: '#0e93af' },
  yellow: { name: '黄色', fill: '#fff7bf', border: '#dfca54', ink: '#69540f', accent: '#ac8c12' },
} as const
export type Color = keyof typeof colors
export type Shape = 'rect' | 'rounded' | 'diamond' | 'ellipse' | 'data' | 'cylinder' | 'document' | 'process' | 'hexagon' | 'pill' | 'text' | 'note'
export type Kind = Size & {
  name: string
  shape: Shape
  color: Color
  icon?: LucideIcon
}
function kind(name: string, shape: Shape, color: Color = 'gray', width = 164, height = 64, icon?: LucideIcon): Kind {
  return { name, shape, color, width, height, icon }
}
export const library = {
  rect: kind('矩形', 'rect'),
  rounded: kind('圆角矩形', 'rounded'),
  diamond: kind('菱形', 'diamond', 'gray', 176, 108),
  ellipse: kind('椭圆', 'ellipse', 'gray', 160, 76),
  data: kind('平行四边形', 'data'),
  cylinder: kind('数据库', 'cylinder', 'gray', 132, 98),
  document: kind('文档', 'document', 'gray', 164, 80),
  process: kind('子流程', 'process'),
  hexagon: kind('六边形', 'hexagon'),
  start: kind('开始', 'pill', 'green', 126, 46, Play),
  task: kind('任务', 'rounded', 'blue', 178, 58, FilePenLine),
  condition: kind('条件判断', 'diamond', 'amber', 182, 106, GitFork),
  review: kind('审批', 'rounded', 'blue', 178, 58, UserRound),
  notification: kind('通知', 'rounded', 'purple', 178, 58, Bell),
  end: kind('结束', 'pill', 'red', 126, 46, Square),
  auto: kind('自动化', 'rounded', 'cyan', 178, 58, Settings),
  delay: kind('等待', 'rounded', 'amber', 178, 58, Clock3),
  archive: kind('归档', 'rounded', 'green', 178, 58, ClipboardCheck),
  reject: kind('驳回', 'rounded', 'red', 178, 58, CircleX),
  approve: kind('通过', 'rounded', 'green', 178, 58, CircleCheck),
  group: kind('会签', 'rounded', 'blue', 178, 58, UsersRound),
  email: kind('邮件', 'rounded', 'purple', 178, 58, Mail),
  trigger: kind('触发器', 'rounded', 'amber', 178, 58, Zap),
  send: kind('发送', 'rounded', 'blue', 178, 58, Send),
  storage: kind('存储', 'rounded', 'cyan', 178, 58, Database),
  text: kind('文本', 'text', 'gray', 144, 42),
  note: kind('便签', 'note', 'yellow', 166, 120),
}
export type NodeType = keyof typeof library
export type FlowNode = Size & Point & {
  id: string
  type: NodeType
  color: Color
  label: string
  fontSize: number
  bold: boolean
}
export type Diagram = { nodes: FlowNode[]; edges: FlowEdge[] }
export type Sheet = Diagram & { name: string; id: string }
export type Selection = { nodes: string[]; edges: string[] }
export const none: Selection = { nodes: [], edges: [] }
export const empty: Diagram = { nodes: [], edges: [] }
export const uid = () => 'f' + Math.random().toString(36).slice(2) + Date.now().toString(36)

export function makeNode(type: NodeType, x: number, y: number, label = library[type].name): FlowNode {
  const { width, height, color } = library[type]
  return { id: uid(), type, x, y, label, width, height, color, fontSize: 16, bold: false }
}
export function makeEdge(from: Endpoint, to: Endpoint, label = '', route: Route = 'elbow'): FlowEdge {
  return { id: uid(), from, to, label, route, color: 'gray', dashed: false, arrow: 'node' in to }
}

function template(name: string, nodes: FlowNode[], links: [number, number, Side?, Side?, string?][]): Sheet {
  const edges = links.map(([from, to, start = 'bottom', end = 'top', label]) =>
    makeEdge({ node: nodes[from].id, side: start }, { node: nodes[to].id, side: end }, label))
  return { id: uid(), name, nodes, edges }
}
export const templates = [
  template('请假审批流程', [
    makeNode('start', 0, 0),
    makeNode('task', 0, 100, '提交请假申请'),
    makeNode('review', 0, 206, '主管审批'),
    makeNode('condition', 0, 336, '审批通过？'),
    makeNode('archive', -292, 470, '人事备案'),
    makeNode('reject', 292, 470, '驳回申请'),
    makeNode('notification', 0, 470, '通知申请人'),
    makeNode('end', 0, 578),
  ], [[0, 1], [1, 2], [2, 3], [3, 4, 'left', 'top', '是'], [3, 5, 'right', 'top', '否'],
    [4, 6, 'right', 'left'], [5, 6, 'left', 'right'], [6, 7]]),
  template('订单处理流程', [
    makeNode('start', 0, 0, '下单'), makeNode('auto', 0, 116, '检查库存'),
    makeNode('condition', 0, 256, '库存充足？'), makeNode('task', -186, 392, '打包发货'),
    makeNode('notification', 186, 392, '缺货通知'), makeNode('end', 0, 524),
  ], [[0, 1], [1, 2], [2, 3, 'left', 'top', '是'], [2, 4, 'right', 'top', '否'], [3, 5, 'bottom', 'left'], [4, 5, 'bottom', 'right']]),
  template('自动化工作流', [
    makeNode('trigger', -268, -92, '表单提交'), makeNode('auto', 0, -92, '解析表单'),
    makeNode('storage', 268, -92, '写入数据库'), makeNode('email', 268, 92, '发送确认邮件'),
    makeNode('delay', 0, 92, '等待 24 小时'), makeNode('notification', -268, 92, '提醒跟进'),
  ], [[0, 1, 'right', 'left'], [1, 2, 'right', 'left'], [2, 3], [3, 4, 'left', 'right'], [4, 5, 'left', 'right']]),
  template('内容发布流程', [
    makeNode('task', 0, 0, '编辑内容'), makeNode('group', 0, 114, '团队评审'),
    makeNode('condition', 0, 260, '审核通过？'), makeNode('send', 0, 404, '发布内容'),
    makeNode('archive', 0, 524, '归档'), makeNode('task', 282, 260, '修改内容'),
  ], [[0, 1], [1, 2], [2, 3, 'bottom', 'top', '是'], [3, 4], [2, 5, 'right', 'left', '否'], [5, 1, 'top', 'right']]),
]

export function translate(point: Point, offset: Point): Point {
  return { x: point.x + offset.x, y: point.y + offset.y }
}

export function selectAll(graph: Diagram): Selection {
  return { nodes: graph.nodes.map(n => n.id), edges: graph.edges.map(e => e.id) }
}

export function copyDiagram(graph: Diagram, offset: Point): Diagram {
  const map = new Map(graph.nodes.map(n => [n.id, uid()]))
  const nodes = graph.nodes.map(n => ({ ...n, id: map.get(n.id)!, ...translate(n, offset) }))
  function copyEndpoint(end: Endpoint): Endpoint {
    return 'node' in end ? { ...end, node: map.get(end.node)! } : translate(end, offset)
  }
  const edges = graph.edges.map(e => ({
    ...e, id: uid(), from: copyEndpoint(e.from), to: copyEndpoint(e.to),
  }))
  return { nodes, edges }
}
