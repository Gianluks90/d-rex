// Quaternioni [x, y, z, w], convenzione standard (prodotto di Hamilton).
// Tenuti qui, senza Babylon, così girano anche nel worker fisico e nei test in Node.

export const IDENTITY = [0, 0, 0, 1]

// a * b : si applica prima b, poi a (come q_a * q_b nella formula di rotazione)
export function quatMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ]
}

export function quatNormalize(q) {
  const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) || 1
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]
}

export function quatFromAxisAngle(axis, angle) {
  const s = Math.sin(angle / 2)
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]
}

// rotazione minima che porta il vettore unitario u su v
export function quatFromTo(u, v) {
  const d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
  if (d > 1 - 1e-9) return [0, 0, 0, 1]
  if (d < -1 + 1e-9) {
    // opposti: mezzo giro attorno a un asse qualsiasi perpendicolare a u
    let axis = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
    const c = [u[1] * axis[2] - u[2] * axis[1], u[2] * axis[0] - u[0] * axis[2], u[0] * axis[1] - u[1] * axis[0]]
    const l = Math.sqrt(c[0] * c[0] + c[1] * c[1] + c[2] * c[2])
    return [c[0] / l, c[1] / l, c[2] / l, 0]
  }
  const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  return quatNormalize([c[0], c[1], c[2], 1 + d])
}

// interpolazione lineare normalizzata tra due quaternioni (basta per passi di 1/60 s)
export function nlerp(a, b, t) {
  let bx = b[0], by = b[1], bz = b[2], bw = b[3]
  if (a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw < 0) {
    bx = -bx; by = -by; bz = -bz; bw = -bw
  }
  return quatNormalize([
    a[0] + (bx - a[0]) * t,
    a[1] + (by - a[1]) * t,
    a[2] + (bz - a[2]) * t,
    a[3] + (bw - a[3]) * t,
  ])
}
