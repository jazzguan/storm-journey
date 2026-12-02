import { cellSegments, type Corners } from './contours'

export function CellDiagram({ values, threshold, unit }: { values: Corners; threshold: number; unit: string }) {
  const lines = cellSegments(values, threshold)
  const points = [[59, 14], [143, 14], [143, 98], [59, 98]]
  const project = ([x, y]: [number, number]) => [59 + 84*x, 14 + 84*y]
  return <svg className="cell-diagram" viewBox="0 0 202 112" role="img"
    aria-label={'单元四角从左上顺时针为 ' + values.map(v => Number.isFinite(v) ? v.toFixed(2) : '缺测').join('、') + ' ' + unit + '，共 ' + lines.length + ' 段等值线'}>
    <rect x={59} y={14} width={84} height={84} fill="#112638" stroke="#678094" />
    {lines.map(([a,b], i) => {
      const [x1,y1] = project(a), [x2,y2] = project(b)
      return <line key={i} {...{ x1,y1,x2,y2 }} stroke="#fff8dc" strokeWidth="2.5"/>
    })}
    {points.map(([x,y], i) => {
      const left = x < 100
      const valid = Number.isFinite(values[i])
      return <g key={i}>
        <circle cx={x} cy={y} r={4.5} fill={valid && values[i] >= threshold ? '#72e9de' : '#0a192a'} stroke="#a0bdc9" strokeWidth="1.5"/>
        <text x={x + (left ? -9 : 9)} y={y + 4} textAnchor={left ? 'end' : 'start'}>{valid ? values[i].toFixed(2) : '缺测'}</text>
      </g>
    })}
  </svg>
}

