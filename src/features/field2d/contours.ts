// Marching Squares on a row-major grid. Corners run clockwise from the top left.
type Point = [number, number]
export type Segment = [Point, Point]
export type Corners = [number, number, number, number]
export interface Cell { row: number; col: number }
export interface GridSlice { grid: Float32Array; nlat: number; nlon: number }

const vertices: Point[] = [[0, 0], [1, 0], [1, 1], [0, 1]]

export function cornersAt(slice: GridSlice, { row, col }: Cell): Corners {
  const k = row * slice.nlon + col
  return [slice.grid[k], slice.grid[k + 1], slice.grid[k + slice.nlon + 1], slice.grid[k + slice.nlon]]
}

export function cellSegments(values: Corners, threshold: number): Segment[] {
  if (!values.every(Number.isFinite)) return []
  const hits: Point[] = []
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    if ((values[i] >= threshold) === (values[j] >= threshold)) continue
    const t = (threshold - values[i]) / (values[j] - values[i])
    hits.push([vertices[i][0] + t * (vertices[j][0] - vertices[i][0]),
               vertices[i][1] + t * (vertices[j][1] - vertices[i][1])])
  }
  if (hits.length === 2) {
    const [a, b] = hits
    return a[0] === b[0] && a[1] === b[1] ? [] : [[a, b]]
  }
  if (hits.length !== 4) return []

  // Bilinear asymptotic decider. At the saddle itself the two branches cross.
  const [a, b, c, d] = values.map(v => v - threshold)
  const det = a * c - b * d
  if (det === 0) return [[hits[0], hits[2]], [hits[1], hits[3]]]
  return det > 0 ? [[hits[0], hits[1]], [hits[2], hits[3]]]
                 : [[hits[0], hits[3]], [hits[1], hits[2]]]
}

export function extractContour(slice: GridSlice, threshold: number) {
  const segments: Segment[] = []
  let example: Cell | null = null
  let closest = Infinity
  for (let row = 0; row < slice.nlat - 1; row++) {
    for (let col = 0; col < slice.nlon - 1; col++) {
      const cell = { row, col }
      const local = cellSegments(cornersAt(slice, cell), threshold)
      if (!local.length) continue
      const distance = (row + 1 - slice.nlat / 2) ** 2 + (col + 1 - slice.nlon / 2) ** 2
      if (distance < closest) { closest = distance; example = cell }
      for (const [[x, y], [u, v]] of local)
        segments.push([[col + x, row + y], [col + u, row + v]])
    }
  }
  return { segments, example }
}

export function countAtThreshold(grid: Float32Array, threshold: number) {
  let valid = 0
  let above = 0
  for (const value of grid) {
    if (!Number.isFinite(value)) continue
    valid++
    if (value >= threshold) above++
  }
  return { valid, above, percent: valid ? 100 * above / valid : null }
}

