// Nobody walks yet: the camera only rides.
export const isWalkingKey = () => false;

export function createWalk() {
  return {
    me: { on: false, x: 0, z: 0 },
    held: new Set(),
    start() {},
    stop() {},
    press() {},
    release() {},
    look() {},
    step() {},
  };
}
