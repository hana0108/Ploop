import { Injectable } from '@angular/core';
import { Motion, AccelListenerEvent } from '@capacitor/motion';
import type { PluginListenerHandle } from '@capacitor/core';

export interface AccelReading {
  x: number;
  y: number;
  z: number;
  timestamp: number;
}

@Injectable({ providedIn: 'root' })
export class MotionService {
  private accelHandle: PluginListenerHandle | null = null;

  async startAccelerometer(onReading: (r: AccelReading) => void, onError: (msg: string) => void): Promise<boolean> {
    try {
      // Request permission on platforms that require it (iOS 13+ / web motion permission)
      const maybePerm = (Motion as unknown as { requestPermissions?: () => Promise<unknown> }).requestPermissions;
      if (typeof maybePerm === 'function') {
        try {
          await maybePerm();
        } catch {
          // ignore; some platforms throw if not needed
        }
      }

      this.accelHandle = await Motion.addListener('accel', (event: AccelListenerEvent) => {
        const a = event.accelerationIncludingGravity ?? event.acceleration;
        if (!a) return;
        onReading({
          x: a.x ?? 0,
          y: a.y ?? 0,
          z: a.z ?? 0,
          timestamp: Date.now(),
        });
      });
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onError(this.friendlyError(msg));
      return false;
    }
  }

  async stopAccelerometer(): Promise<void> {
    try {
      if (this.accelHandle) {
        await this.accelHandle.remove();
        this.accelHandle = null;
      } else {
        // fallback: remove all accel listeners
        await Motion.removeAllListeners();
      }
    } catch {
      // best-effort cleanup
      this.accelHandle = null;
    }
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
