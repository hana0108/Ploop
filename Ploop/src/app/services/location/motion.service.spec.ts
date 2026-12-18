import { Motion } from '@capacitor/motion';
import type { AccelListener, AccelListenerEvent } from '@capacitor/motion';
import type { PluginListenerHandle } from '@capacitor/core';
import { MotionService } from './motion.service';

vi.mock('@capacitor/motion', () => ({
  Motion: { addListener: vi.fn() },
}));

describe('MotionService', () => {
  let service: MotionService;
  let emit: AccelListener | undefined;
  let remove: () => Promise<void>;

  beforeEach(() => {
    service = new MotionService();
    emit = undefined;
    const removeSpy = vi.fn(async () => undefined);
    remove = removeSpy;
    vi.mocked(Motion.addListener).mockImplementation((async (_eventName: string, listener: AccelListener) => {
      emit = listener;
      return { remove: async () => remove() } satisfies PluginListenerHandle;
    }) as unknown as typeof Motion.addListener);
  });

  afterEach(async () => {
    await service.stopAccelerometer();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('uses linear acceleration and preserves the sensor interval', async () => {
    const onReading = vi.fn();
    const started = await service.startAccelerometer(onReading, vi.fn());

    emit?.({
      acceleration: { x: 1.25, y: -2, z: 0.5 },
      accelerationIncludingGravity: { x: 1.25, y: -2, z: 10.3 },
      interval: 16,
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
    } satisfies AccelListenerEvent);

    expect(started).toBe(true);
    expect(onReading).toHaveBeenCalledWith(expect.objectContaining({
      x: 1.25,
      y: -2,
      z: 0.5,
      interval: 16,
      includesGravity: false,
    }));
  });

  it('falls back to gravity-included values when linear acceleration is unavailable', async () => {
    const onReading = vi.fn();
    await service.startAccelerometer(onReading, vi.fn());

    emit?.({
      acceleration: { x: null, y: null, z: null },
      accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
      interval: 20,
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
    } as unknown as AccelListenerEvent);

    expect(onReading).toHaveBeenCalledWith(expect.objectContaining({
      x: 0,
      y: 0,
      z: 9.81,
      interval: 20,
      includesGravity: true,
    }));
  });

  it('reports an error and removes the listener if no usable sensor data arrives', async () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    await service.startAccelerometer(vi.fn(), onError);

    emit?.({
      acceleration: { x: null, y: null, z: null },
      accelerationIncludingGravity: { x: null, y: null, z: null },
      interval: 20,
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
    } as unknown as AccelListenerEvent);
    await vi.advanceTimersByTimeAsync(5000);

    expect(onError).toHaveBeenCalledWith(expect.stringContaining('no envió datos'));
    expect(remove).toHaveBeenCalledOnce();
  });
});
