import { Injectable } from '@angular/core';
import { Motion, AccelListenerEvent } from '@capacitor/motion';
import type { PluginListenerHandle } from '@capacitor/core';

export interface AccelReading {
  x: number;
  y: number;
  z: number;
  timestamp: number;
  interval: number | null;
  includesGravity: boolean;
}

@Injectable({ providedIn: 'root' })
export class MotionService {
  private accelHandle: PluginListenerHandle | null = null;
  private noDataTimeout?: ReturnType<typeof setTimeout>;

  async startAccelerometer(onReading: (r: AccelReading) => void, onError: (msg: string) => void): Promise<boolean> {
    try {
      await this.stopAccelerometer();
      const motionEvent = typeof DeviceMotionEvent === 'undefined'
        ? undefined
        : DeviceMotionEvent as typeof DeviceMotionEvent & {
          requestPermission?: () => Promise<'granted' | 'denied'>;
        };
      if (typeof motionEvent?.requestPermission === 'function') {
        const permission = await motionEvent.requestPermission();
        if (permission !== 'granted') {
          throw new Error('No se concedió permiso para acceder al acelerómetro.');
        }
      }

      this.accelHandle = await Motion.addListener('accel', (event: AccelListenerEvent) => {
        const linear = this.isValidAcceleration(event.acceleration) ? event.acceleration : null;
        const withGravity = this.isValidAcceleration(event.accelerationIncludingGravity)
          ? event.accelerationIncludingGravity
          : null;
        const acceleration = linear ?? withGravity;
        if (!acceleration) return;
        this.clearNoDataTimeout();
        onReading({
          x: acceleration.x,
          y: acceleration.y,
          z: acceleration.z,
          timestamp: Date.now(),
          interval: Number.isFinite(event.interval) && event.interval > 0 ? event.interval : null,
          includesGravity: linear === null,
        });
      });
      this.noDataTimeout = setTimeout(() => {
        void this.stopAccelerometer();
        onError('El acelerómetro no envió datos. Comprueba que el dispositivo tenga sensor y vuelve a intentarlo.');
      }, 5000);
      return true;
    } catch (err) {
      await this.stopAccelerometer();
      const msg = err instanceof Error ? err.message : String(err);
      onError(this.friendlyError(msg));
      return false;
    }
  }

  async stopAccelerometer(): Promise<void> {
    this.clearNoDataTimeout();
    try {
      if (this.accelHandle) {
        await this.accelHandle.remove();
        this.accelHandle = null;
      }
    } catch {
      this.accelHandle = null;
    }
  }

  private clearNoDataTimeout(): void {
    if (this.noDataTimeout) {
      clearTimeout(this.noDataTimeout);
      this.noDataTimeout = undefined;
    }
  }

  private isValidAcceleration(value: AccelListenerEvent['acceleration'] | null | undefined): value is NonNullable<AccelListenerEvent['acceleration']> {
    return value !== null
      && value !== undefined
      && Number.isFinite(value.x)
      && Number.isFinite(value.y)
      && Number.isFinite(value.z);
  }

  friendlyError(raw: string): string {
    const m = raw.toLowerCase();
    if (m.includes('permission') || m.includes('denied') || m.includes('not allowed')) {
      return 'No se concedió permiso para acceder al acelerómetro. Revisa los permisos del navegador/dispositivo.';
    }
    if (m.includes('not available') || m.includes('not implemented') || m.includes('undefined')) {
      return 'El acelerómetro no está disponible en este dispositivo/navegador.';
    }
    return raw || 'No se pudo iniciar el acelerómetro.';
  }
}
