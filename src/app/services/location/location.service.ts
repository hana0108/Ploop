import { Injectable } from '@angular/core';
import { Geolocation, PermissionStatus, Position, WatchPositionCallback } from '@capacitor/geolocation';

export type LocationPermissionState = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' | 'unknown';

export interface LocationFix {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  timestamp: number;
}

export interface LocationErrorInfo {
  code?: number | string;
  message: string;
  kind: 'permission-denied' | 'permission-denied-permanently' | 'gps-disabled' | 'timeout' | 'unavailable' | 'unknown';
}

@Injectable({ providedIn: 'root' })
export class LocationService {
  async checkPermissions(): Promise<LocationPermissionState> {
    try {
      const status: PermissionStatus = await Geolocation.checkPermissions();
      return (status.location as LocationPermissionState) ?? 'unknown';
    } catch {
      return 'unknown';
    }
  }

  async requestPermissions(): Promise<LocationPermissionState> {
    try {
      const status: PermissionStatus = await Geolocation.requestPermissions();
      return (status.location as LocationPermissionState) ?? 'unknown';
    } catch {
      return 'unknown';
    }
  }

  /**
   * Ensures we have permission when possible. Returns the final state.
   * Note: granted permission does NOT guarantee GPS/location services are enabled.
   * On web, the real browser prompt may only appear when requesting the position.
   */
  async ensurePermission(): Promise<LocationPermissionState> {
    const current = await this.checkPermissions();
    if (current === 'granted' || current === 'denied') return current;
    const requested = await this.requestPermissions();
    return requested;
  }

  async getCurrentPosition(): Promise<LocationFix> {
    const position: Position = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0,
    });
    return this.toFix(position);
  }

  async watchPosition(callback: WatchPositionCallback): Promise<string> {
    return Geolocation.watchPosition(
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      callback,
    );
  }

  async clearWatch(watchId: string): Promise<void> {
    await Geolocation.clearWatch({ id: watchId });
  }

  toFix(position: Position): LocationFix {
    return {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      accuracy: typeof position.coords.accuracy === 'number' ? position.coords.accuracy : null,
      timestamp: position.timestamp ?? Date.now(),
    };
  }

  classifyError(err: unknown, permissionState?: LocationPermissionState): LocationErrorInfo {
    const anyErr = err as { code?: number | string; message?: string } | null | undefined;
    const rawMessage = (anyErr?.message || String(err || '')).toLowerCase();
    const code = anyErr?.code;

    // Capacitor/web geolocation code 1 = PERMISSION_DENIED
    if (code === 1 || rawMessage.includes('permission') || rawMessage.includes('denied')) {
      const permanent = permissionState === 'denied';
      return {
        code,
        kind: permanent ? 'permission-denied-permanently' : 'permission-denied',
        message: permanent
          ? 'Location permission was denied. Enable it in your device/app settings to continue.'
          : 'Location permission is required to get your position.',
      };
    }
    // code 2 = POSITION_UNAVAILABLE
    if (code === 2 || rawMessage.includes('location unavailable') || rawMessage.includes('position unavailable') || rawMessage.includes('disabled') || rawMessage.includes('gps')) {
      return {
        code,
        kind: 'gps-disabled',
        message: 'Location services seem disabled or unavailable. Turn on GPS/location services and try again.',
      };
    }
    // code 3 = TIMEOUT
    if (code === 3 || rawMessage.includes('timeout') || rawMessage.includes('timed out')) {
      return {
        code,
        kind: 'timeout',
        message: 'Getting your location took too long. Check your GPS signal and try again.',
      };
    }
    if (rawMessage.includes('not implemented') || rawMessage.includes('unavailable') || rawMessage.includes('not supported')) {
      return {
        code,
        kind: 'unavailable',
        message: 'Location is not available on this device/browser.',
      };
    }
    return {
      code,
      kind: 'unknown',
      message: (anyErr?.message as string) || 'An unexpected location error occurred.',
    };
  }

  userMessage(info: LocationErrorInfo): string {
    switch (info.kind) {
      case 'permission-denied':
        return 'Necesitamos permiso de ubicación. Acepta el permiso para obtener tu posición.';
      case 'permission-denied-permanently':
        return 'El permiso de ubicación fue denegado. Actívalo en Ajustes > Aplicaciones > Ploop > Permisos.';
      case 'gps-disabled':
        return 'Los servicios de ubicación/GPS parecen desactivados. Activa la ubicación del dispositivo e inténtalo de nuevo.';
      case 'timeout':
        return 'No se pudo obtener la ubicación a tiempo. Verifica la señal GPS e inténtalo otra vez.';
      case 'unavailable':
        return 'La ubicación no está disponible en este dispositivo/navegador.';
      default:
        return info.message || 'Ocurrió un error al obtener la ubicación.';
    }
  }
}
