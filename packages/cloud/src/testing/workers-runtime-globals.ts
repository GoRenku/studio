// Node test stand-ins for the Workers runtime globals the cloud code uses.
import { timingSafeEqual } from 'node:crypto';
import './websocket-stand-ins.js';

// FixedLengthStream: the Workers runtime checks that exactly the declared bytes pass; here they pass unchanged.
class FixedLengthStreamStandIn extends TransformStream<Uint8Array, Uint8Array> {
  constructor(expectedLength: number | bigint) {
    let seen = 0;
    super({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        controller.enqueue(chunk);
      },
      flush(controller) {
        if (seen !== Number(expectedLength)) controller.error(new TypeError(`FixedLengthStream expected ${expectedLength} bytes and saw ${seen}.`));
      },
    });
  }
}

Object.assign(globalThis, { FixedLengthStream: FixedLengthStreamStandIn });
// crypto.subtle.timingSafeEqual: a Workers extension of Web Crypto.
Object.defineProperty(crypto.subtle, 'timingSafeEqual', {
  configurable: true,
  value: (left: ArrayBuffer, right: ArrayBuffer) => timingSafeEqual(Buffer.from(left), Buffer.from(right)),
});

export {};
