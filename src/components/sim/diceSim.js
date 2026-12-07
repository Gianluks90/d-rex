// Simulazione fisica dei dadi, deterministica e senza rendering.
//
// Differenze rispetto a physics.worker.js (che per ora resta com'è):
//  - nessun globale del worker (self, postMessage): si può eseguire ovunque, anche in Node per i test
//  - passo FISSO (FIXED_DT) invece del tempo reale tra i frame
//  - tutto il "caso" viene da un seed (vedi prng.js), mai da Math.random
//  - restituisce i keyframe di tutto il tiro, pronti per il replay
//
// Le formule di lancio (posizione, velocità, spin) sono copiate dal worker originale
// per mantenere lo stesso "feeling" dei dadi.

import { mulberry32, deriveSeed, lerp } from './prng.js'

export const FIXED_DT = 1 / 60

export const defaultSimOptions = {
  size: 9.5,
  startingHeight: 8,
  spinForce: 6,
  throwForce: 5,
  gravity: 1,
  mass: 1,
  friction: 0.8,
  restitution: 0.1,
  linearDamping: 0.5,
  angularDamping: 0.4,
  settleTimeout: 5000, // ms, come nel worker
  scale: 5,
  aspect: 16 / 9, // proporzioni del vassoio simulato: fisse, uguali per tutti i client
  launchInterval: 1, // passi tra un dado e il successivo (nel worker erano ~10 ms)
  maxSteps: 900, // limite di sicurezza (15 s simulati)
}

const computeGravity = (gravity, mass) => (gravity === 0 ? 0 : gravity + mass / 3)
const computeMass = (mass) => 1 + mass / 3
const computeSpin = (spin, spinScale = 40) => spin / spinScale
const computeThrowForce = (throwForce, mass, scale) => (throwForce / 2 / mass) * (1 + scale / 6)
const computeStartingHeight = (h) => (h < 1 ? 1 : h)

function resolveOptions(userOptions = {}) {
  const config = { ...defaultSimOptions, ...userOptions }
  // stesso ordine di physics.worker.js init(): la gravità usa la massa "grezza"
  config.gravity = computeGravity(config.gravity, config.mass)
  config.mass = computeMass(config.mass)
  config.spinForce = computeSpin(config.spinForce)
  config.throwForce = computeThrowForce(config.throwForce, config.mass, config.scale)
  config.startingHeight = computeStartingHeight(config.startingHeight)
  return config
}

/**
 * @param {object} params
 * @param {object} params.Ammo      istanza di Ammo già inizializzata
 * @param {Array}  params.colliders mesh collider del tema: { name|id, positions, scaling, physicsMass }
 * @param {object} [params.options] vedi defaultSimOptions
 */
export function createDiceSim({ Ammo, colliders, options = {} }) {
  const config = resolveOptions(options)

  const tmpVec = new Ammo.btVector3(0, 0, 0)
  const setVec = (x, y, z) => {
    tmpVec.setValue(x, y, z)
    return tmpVec
  }

  // --- forme convesse, una per tipo di dado, riusate fra i tiri ---
  const hulls = {}
  const physicsMass = {}
  for (const c of colliders) {
    const type = (c.id || c.name).replace('_collider', '')
    const hull = new Ammo.btConvexHullShape()
    for (let i = 0; i < c.positions.length; i += 3) {
      hull.addPoint(setVec(c.positions[i], c.positions[i + 1], c.positions[i + 2]), true)
    }
    const s = c.scaling || [1, 1, 1]
    hull.setLocalScaling(setVec(s[0] * config.scale, s[1] * config.scale, s[2] * config.scale))
    hulls[type] = hull
    physicsMass[type] = c.physicsMass || 0.1
  }
  // come nel worker: se manca il d100 si usa il collider del d10
  if (!hulls.d100 && hulls.d10) {
    hulls.d100 = hulls.d10
    physicsMass.d100 = physicsMass.d10
  }

  function addStaticBox(world, halfExtents, origin, keep) {
    const t = new Ammo.btTransform()
    t.setIdentity()
    t.setOrigin(setVec(origin[0], origin[1], origin[2]))
    const shape = new Ammo.btBoxShape(setVec(halfExtents[0], halfExtents[1], halfExtents[2]))
    const motion = new Ammo.btDefaultMotionState(t)
    const inertia = new Ammo.btVector3(0, 0, 0)
    const info = new Ammo.btRigidBodyConstructionInfo(0, motion, shape, inertia)
    const body = new Ammo.btRigidBody(info)
    body.setFriction(config.friction)
    body.setRestitution(config.restitution)
    world.addRigidBody(body)
    keep.push(t, shape, motion, inertia, info, body)
    return body
  }

  // vassoio: pavimento, soffitto, 4 pareti (stesse misure di addBoxToWorld nel worker)
  function buildTray(world, keep) {
    const { size, aspect } = config
    const height = config.startingHeight + 10
    const bodies = []
    bodies.push(addStaticBox(world, [size * aspect, 1, size], [0, -0.5, 0], keep))
    bodies.push(addStaticBox(world, [size * aspect, 1, size], [0, height - 0.5, 0], keep))
    bodies.push(addStaticBox(world, [size * aspect, height, 1], [0, 0, -size / 2 - 0.5], keep))
    bodies.push(addStaticBox(world, [size * aspect, height, 1], [0, 0, size / 2 + 0.5], keep))
    bodies.push(addStaticBox(world, [1, height, size], [(size * aspect) / -2 - 0.5, 0, 0], keep))
    bodies.push(addStaticBox(world, [1, height, size], [(size * aspect) / 2 + 0.5, 0, 0], keep))
    return bodies
  }

  // punto di partenza del tiro, uguale per tutti i dadi (come setStartPosition nel worker)
  function startPositionFrom(rng) {
    const { size, aspect } = config
    const edgeOffset = 0.5
    const xMin = (size * aspect) / 2 - edgeOffset
    const xMax = (size * aspect) / -2 + edgeOffset
    const yMin = size / 2 - edgeOffset
    const yMax = size / -2 + edgeOffset
    const xEnvelope = lerp(xMin, xMax, rng())
    const yEnvelope = lerp(yMin, yMax, rng())
    const tossFromTop = Math.round(rng())
    const tossFromLeft = Math.round(rng())
    const tossX = Math.round(rng())
    return [
      tossX ? xEnvelope : tossFromLeft ? xMax : xMin,
      config.startingHeight,
      tossX ? (tossFromTop ? yMax : yMin) : yEnvelope,
    ]
  }

  function spawnDie({ world, keep, type, startPosition, rng }) {
    const hull = hulls[type]
    if (!hull) throw new Error(`No collider for ${type}`)
    const mass = (physicsMass[type] || 0.1) * config.mass * config.scale

    // rotazione iniziale casuale (non normalizzata, come nel worker: btTransform la normalizza)
    const q = [lerp(-1.5, 1.5, rng()), lerp(-1.5, 1.5, rng()), lerp(-1.5, 1.5, rng()), -1]

    const transform = new Ammo.btTransform()
    transform.setIdentity()
    transform.setOrigin(setVec(startPosition[0], startPosition[1], startPosition[2]))
    const quat = new Ammo.btQuaternion(q[0], q[1], q[2], q[3])
    transform.setRotation(quat)
    const motion = new Ammo.btDefaultMotionState(transform)
    const inertia = new Ammo.btVector3(0, 0, 0)
    hull.calculateLocalInertia(mass, inertia)
    const info = new Ammo.btRigidBodyConstructionInfo(mass, motion, hull, inertia)
    const body = new Ammo.btRigidBody(info)
    body.setActivationState(4) // disattiva lo "sleep" automatico di Bullet
    body.setCollisionFlags(0)
    body.setFriction(config.friction)
    body.setRestitution(config.restitution)
    body.setDamping(config.linearDamping, config.angularDamping)
    world.addRigidBody(body)
    keep.push(transform, quat, motion, inertia, info, body)

    // lancio (rollDie nel worker)
    body.setLinearVelocity(
      setVec(
        lerp(-startPosition[0] * 0.5, -startPosition[0] * config.throwForce, rng()),
        lerp(-startPosition[1], -startPosition[1] * 2, rng()),
        lerp(-startPosition[2] * 0.5, -startPosition[2] * config.throwForce, rng())
      )
    )
    const flippy = rng() > 0.5 ? 1 : -1
    const spinny = lerp(config.spinForce * 0.5, config.spinForce, rng())
    const force = new Ammo.btVector3(spinny * flippy, spinny * -flippy, spinny * flippy)
    const impulseScale =
      Math.abs(config.scale - 1) + config.scale * config.scale * (mass / config.mass) * 0.75
    body.applyImpulse(force, setVec(impulseScale, impulseScale, impulseScale))
    keep.push(force)

    return body
  }

  /**
   * Simula un tiro intero senza disegnare nulla.
   * @param {object} roll
   * @param {number} roll.seed   seed del tiro (uguale per tutti i client)
   * @param {Array<{id?:any, sides:number|string}>} roll.dice
   * @returns {{ steps:number, dt:number, dice:Array }}
   */
  function simulate({ seed, dice }) {
    const keep = [] // oggetti Ammo da distruggere a fine tiro
    const collisionConfiguration = new Ammo.btDefaultCollisionConfiguration()
    const dispatcher = new Ammo.btCollisionDispatcher(collisionConfiguration)
    const broadphase = new Ammo.btDbvtBroadphase()
    const solver = new Ammo.btSequentialImpulseConstraintSolver()
    const world = new Ammo.btDiscreteDynamicsWorld(dispatcher, broadphase, solver, collisionConfiguration)
    const gravityVec = new Ammo.btVector3(0, -9.81 * config.gravity, 0)
    world.setGravity(gravityVec)
    keep.push(gravityVec)

    const trayBodies = buildTray(world, keep)

    const startRng = mulberry32(deriveSeed(seed, -1))
    const startPosition = startPositionFrom(startRng)

    const timeoutSteps = Math.round(config.settleTimeout / (1000 / 60))
    const states = dice.map((d, i) => ({
      id: d.id ?? i,
      sides: d.sides,
      type: Number.isInteger(d.sides) ? `d${d.sides}` : d.sides,
      index: i,
      launchStep: i * config.launchInterval,
      body: null,
      asleep: false,
      forced: false, // true se si è fermato per timeout invece che per quiete
      startStep: 0,
      restStep: null,
      timeout: timeoutSteps,
      frames: [],
    }))

    const tmpTrans = new Ammo.btTransform()
    const zero = new Ammo.btVector3(0, 0, 0)
    let step = 0

    for (; step < config.maxSteps; step++) {
      // lancia i dadi in programma per questo passo
      for (const s of states) {
        if (!s.body && s.launchStep === step) {
          const rng = mulberry32(deriveSeed(seed, s.index))
          s.body = spawnDie({ world, keep, type: s.type, startPosition, rng })
          s.startStep = step
        }
      }

      world.stepSimulation(FIXED_DT, 1, FIXED_DT)

      let allDone = true
      for (const s of states) {
        if (!s.body) {
          allDone = false
          continue
        }
        if (s.asleep) continue

        s.body.getMotionState().getWorldTransform(tmpTrans)
        const p = tmpTrans.getOrigin()
        const q = tmpTrans.getRotation()
        s.frames.push(p.x(), p.y(), p.z(), q.x(), q.y(), q.z(), q.w())

        const speed = s.body.getLinearVelocity().length()
        const tilt = s.body.getAngularVelocity().length()
        const quiet = speed < 0.01 && tilt < 0.005
        if (quiet || s.timeout < 0) {
          s.asleep = true
          s.forced = !quiet
          s.restStep = step
          s.body.setLinearVelocity(zero)
          s.body.setAngularVelocity(zero)
          s.body.setMassProps(0, zero)
          s.body.forceActivationState(3) // il dado diventa un ostacolo fermo per gli altri
        } else {
          s.timeout -= 1
          allDone = false
        }
      }
      if (allDone) {
        step++
        break
      }
    }

    // un dado ancora in movimento allo scadere di maxSteps viene considerato "forzato"
    for (const s of states) {
      if (!s.asleep) {
        s.forced = true
        s.restStep = step - 1
      }
    }

    // pulizia
    for (const b of trayBodies) world.removeRigidBody(b)
    for (const s of states) if (s.body) world.removeRigidBody(s.body)
    for (const o of keep) Ammo.destroy(o)
    Ammo.destroy(tmpTrans)
    Ammo.destroy(zero)
    Ammo.destroy(world)
    Ammo.destroy(solver)
    Ammo.destroy(broadphase)
    Ammo.destroy(dispatcher)
    Ammo.destroy(collisionConfiguration)

    return {
      steps: step,
      dt: FIXED_DT,
      seed,
      startPosition,
      dice: states.map((s) => ({
        id: s.id,
        sides: s.sides,
        type: s.type,
        startStep: s.startStep,
        restStep: s.restStep,
        forced: s.forced,
        frames: Float32Array.from(s.frames), // 7 numeri per passo: px py pz qx qy qz qw
      })),
    }
  }

  function dispose() {
    const done = new Set()
    for (const h of Object.values(hulls)) {
      if (!done.has(h)) Ammo.destroy(h)
      done.add(h)
    }
    Ammo.destroy(tmpVec)
  }

  return { simulate, dispose, config }
}
