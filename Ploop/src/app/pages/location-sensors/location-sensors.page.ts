import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, OnDestroy, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { LocationService, LocationFix, LocationPermissionState } from '../../services/location/location.service';
import { MotionService, AccelReading } from '../../services/location/motion.service';
import { haversineDistanceMeters, isWithinRadiusMeters } from '../../utils/haversine';

type LMap = import('leaflet').Map;
type LCircleMarker = import('leaflet').CircleMarker;
type LCircle = import('leaflet').Circle;

@Component({
  standalone: true,
  imports: [IonContent, IonIcon, CommonModule, FormsModule, RouterModule],
  templateUrl: './location-sensors.page.html',
  styleUrl: './location-sensors.page.scss',
})
export class LocationSensorsPage implements AfterViewInit, OnDestroy {
  private readonly location = inject(LocationService);
  private readonly motion = inject(MotionService);
  private readonly cdr = inject(ChangeDetectorRef);

  @ViewChild('mapContainer', { static: false }) mapContainer?: ElementRef<HTMLDivElement>;

  // Location state
  permissionState: LocationPermissionState | 'unknown' = 'unknown';
  locationStatus = 'Sin consultar';
  locationStatusKind: 'idle' | 'ok' | 'warn' | 'error' | 'loading' = 'idle';
  currentFix: LocationFix | null = null;
  lastUpdateLabel = '—';
  loadingLocation = false;
  watching = false;
  watchId: string | null = null;
  watchUpdates = 0;
  locationMessage = '';

  // Geofence
  refLat: number | null = null;
  refLon: number | null = null;
  radiusMeters = 100;
  geofenceDistance: number | null = null;
  geofenceInside: boolean | null = null;
  geofenceMessage = '';

  // Motion
  accel: AccelReading | null = null;
  accelStatus = 'Detenido';
  accelStatusKind: 'idle' | 'ok' | 'warn' | 'error' = 'idle';
  accelRunning = false;
  accelMessage = '';

  // Map
  private map?: LMap;
  private marker?: LCircleMarker;
  private accuracyCircle?: LCircle;
  private geofenceCircle?: LCircle;
  private geofenceMarker?: LCircleMarker;
  private leaflet?: typeof import('leaflet');

  async ngAfterViewInit(): Promise<void> {
    await this.refreshPermission();
  }

  async ionViewDidEnter(): Promise<void> {
    await this.initMap();
    requestAnimationFrame(() => this.map?.invalidateSize({ pan: false }));
  }

  ngOnDestroy(): void {
    void this.stopWatch();
    void this.stopAccel();
    this.destroyMap();
  }

  async refreshPermission(): Promise<void> {
    this.permissionState = await this.location.checkPermissions();
    this.cdr.markForCheck();
  }

  async getCurrentLocation(): Promise<void> {
    this.loadingLocation = true;
    this.locationMessage = '';
    this.locationStatus = 'Obteniendo ubicación...';
    this.locationStatusKind = 'loading';
    this.cdr.markForCheck();
    try {
      const perm = await this.location.ensurePermission();
      this.permissionState = perm;
      if (perm === 'denied') {
        const info = this.location.classifyError({ message: 'permission denied' }, perm);
        this.locationStatus = 'Permiso no concedido';
        this.locationStatusKind = 'warn';
        this.locationMessage = this.location.userMessage(info);
        return;
      }
      // For 'prompt'/'prompt-with-rationale'/'unknown' we still attempt the real request,
      // because on web the browser permission prompt is triggered by getCurrentPosition().
      const fix = await this.location.getCurrentPosition();
      this.permissionState = await this.location.checkPermissions().catch(() => this.permissionState);
      this.applyFix(fix, 'Ubicación actual obtenida');
    } catch (err) {
      this.permissionState = await this.location.checkPermissions().catch(() => this.permissionState);
      const info = this.location.classifyError(err, this.permissionState);
      this.locationStatus = info.kind === 'permission-denied' || info.kind === 'permission-denied-permanently'
        ? 'Permiso no concedido'
        : 'Error al obtener ubicación';
      this.locationStatusKind = info.kind === 'permission-denied' || info.kind === 'permission-denied-permanently' ? 'warn' : 'error';
      this.locationMessage = this.location.userMessage(info);
    } finally {
      this.loadingLocation = false;
      this.cdr.markForCheck();
    }
  }
  async toggleWatch(): Promise<void> {
    if (this.watching) {
      await this.stopWatch();
      return;
    }
    await this.startWatch();
  }

  private async startWatch(): Promise<void> {
    this.locationMessage = '';
    try {
      const perm = await this.location.ensurePermission();
      this.permissionState = perm;
      if (perm === 'denied') {
        const info = this.location.classifyError({ message: 'permission denied' }, perm);
        this.locationStatus = 'Permiso no concedido';
        this.locationStatusKind = 'warn';
        this.locationMessage = this.location.userMessage(info);
        this.cdr.markForCheck();
        return;
      }
      if (this.watchId) {
        await this.location.clearWatch(this.watchId);
        this.watchId = null;
      }
      this.watchUpdates = 0;
      this.watching = true;
      this.locationStatus = 'Seguimiento activo';
      this.locationStatusKind = 'ok';
      this.cdr.markForCheck();

      this.watchId = await this.location.watchPosition((position, err) => {
        if (err) {
          void this.location.checkPermissions().then((p) => { this.permissionState = p; this.cdr.markForCheck(); });
          const info = this.location.classifyError(err, this.permissionState);
          this.locationStatus = 'Error en seguimiento';
          this.locationStatusKind = 'error';
          this.locationMessage = this.location.userMessage(info);
          this.cdr.markForCheck();
          return;
        }
        if (position) {
          this.permissionState = 'granted';
          const fix = this.location.toFix(position);
          this.watchUpdates += 1;
          this.applyFix(fix, 'Seguimiento activo');
          this.cdr.markForCheck();
        }
      });
    } catch (err) {
      this.permissionState = await this.location.checkPermissions().catch(() => this.permissionState);
      const info = this.location.classifyError(err, this.permissionState);
      this.locationStatus = 'No se pudo iniciar el seguimiento';
      this.locationStatusKind = 'error';
      this.locationMessage = this.location.userMessage(info);
      this.watching = false;
      this.cdr.markForCheck();
    }
  }

  async stopWatch(): Promise<void> {
    if (this.watchId) {
      const id = this.watchId;
      this.watchId = null;
      try {
        await this.location.clearWatch(id);
      } catch {
        // ignore
      }
    }
    if (this.watching) {
      this.watching = false;
      this.locationStatus = this.currentFix ? 'Seguimiento detenido' : 'Sin consultar';
      this.locationStatusKind = 'idle';
      this.cdr.markForCheck();
    }
  }

  private applyFix(fix: LocationFix, status: string): void {
    this.currentFix = fix;
    this.lastUpdateLabel = new Date(fix.timestamp).toLocaleString();
    this.locationStatus = status;
    this.locationStatusKind = 'ok';
    this.updateMap(fix);
    this.evaluateGeofence();
  }

  // --- Map ---
  private async initMap(): Promise<void> {
    if (this.map || !this.mapContainer) return;
    const L = await import('leaflet');
    this.leaflet = L;

    this.map = L.map(this.mapContainer.nativeElement, {
      zoomControl: true,
      center: [18.4861, -69.9312],
      zoom: 15,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(this.map);

    if (this.currentFix) this.updateMap(this.currentFix);
    setTimeout(() => this.map?.invalidateSize(), 0);
  }

  private updateMap(fix: LocationFix): void {
    if (!this.map || !this.leaflet) return;
    const L = this.leaflet;
    const latlng: [number, number] = [fix.latitude, fix.longitude];

    if (!this.marker) {
      this.marker = L.circleMarker(latlng, {
        radius: 9,
        color: '#ffffff',
        weight: 3,
        fillColor: '#c96f8d',
        fillOpacity: 1,
      }).addTo(this.map).bindPopup('Tu ubicación actual');
    } else {
      this.marker.setLatLng(latlng);
    }

    if (fix.accuracy !== null && isFinite(fix.accuracy)) {
      if (!this.accuracyCircle) {
        this.accuracyCircle = L.circle(latlng, {
          radius: fix.accuracy,
          color: '#c96f8d',
          fillColor: '#c96f8d',
          fillOpacity: 0.12,
          weight: 1,
        }).addTo(this.map);
      } else {
        this.accuracyCircle.setLatLng(latlng);
        this.accuracyCircle.setRadius(fix.accuracy);
      }
    }

    this.map.setView(latlng, this.map.getZoom() < 16 ? 16 : this.map.getZoom(), { animate: true });
    setTimeout(() => this.map?.invalidateSize(), 50);
  }

  private destroyMap(): void {
    if (this.map) {
      this.map.remove();
      this.map = undefined;
      this.marker = undefined;
      this.accuracyCircle = undefined;
      this.geofenceCircle = undefined;
      this.geofenceMarker = undefined;
    }
  }

  // --- Geofence ---
  useCurrentAsReference(): void {
    if (!this.currentFix) {
      this.geofenceMessage = 'Primero obtÃ©n tu ubicación actual para usarla como referencia.';
      this.cdr.markForCheck();
      return;
    }
    this.refLat = this.currentFix.latitude;
    this.refLon = this.currentFix.longitude;
    this.geofenceMessage = 'Punto de referencia establecido en tu ubicación actual.';
    this.syncGeofenceMap();
    this.evaluateGeofence();
    this.cdr.markForCheck();
  }

  onGeofenceChange(): void {
    this.syncGeofenceMap();
    this.evaluateGeofence();
  }

  private syncGeofenceMap(): void {
    if (!this.map || !this.leaflet) return;
    const L = this.leaflet;
    const lat = this.refLat;
    const lon = this.refLon;
    const radius = Number(this.radiusMeters);
    if (lat == null || lon == null || !isFinite(lat) || !isFinite(lon) || !isFinite(radius) || radius < 0) {
      if (this.geofenceCircle) { this.geofenceCircle.remove(); this.geofenceCircle = undefined; }
      if (this.geofenceMarker) { this.geofenceMarker.remove(); this.geofenceMarker = undefined; }
      return;
    }
    const latlng: [number, number] = [lat, lon];
    if (!this.geofenceMarker) {
      this.geofenceMarker = L.circleMarker(latlng, {
        radius: 7,
        color: '#7a5ea8',
        fillColor: '#7a5ea8',
        fillOpacity: 0.8,
      }).addTo(this.map).bindPopup('Punto de referencia');
    } else {
      this.geofenceMarker.setLatLng(latlng);
    }
    if (!this.geofenceCircle) {
      this.geofenceCircle = L.circle(latlng, {
        radius,
        color: '#7a5ea8',
        fillColor: '#7a5ea8',
        fillOpacity: 0.08,
        weight: 1,
      }).addTo(this.map);
    } else {
      this.geofenceCircle.setLatLng(latlng);
      this.geofenceCircle.setRadius(radius);
    }
  }

  evaluateGeofence(): void {
    if (!this.currentFix || this.refLat == null || this.refLon == null) {
      this.geofenceDistance = null;
      this.geofenceInside = null;
      return;
    }
    const radius = Number(this.radiusMeters);
    if (!isFinite(radius) || radius < 0) {
      this.geofenceDistance = null;
      this.geofenceInside = null;
      return;
    }
    const result = isWithinRadiusMeters(
      this.currentFix.latitude,
      this.currentFix.longitude,
      this.refLat,
      this.refLon,
      radius,
    );
    this.geofenceDistance = result.distanceMeters;
    this.geofenceInside = result.inside;
  }

  formatDistance(meters: number | null): string {
    if (meters == null || !isFinite(meters)) return '—';
    if (meters < 1000) return `${meters.toFixed(1)} m`;
    return `${(meters / 1000).toFixed(3)} km`;
  }

  formatCoord(value: number | null): string {
    if (value == null || !isFinite(value)) return '—';
    return value.toFixed(6);
  }

  // --- Motion ---
  async toggleAccel(): Promise<void> {
    if (this.accelRunning) {
      await this.stopAccel();
      return;
    }
    await this.startAccel();
  }

  private async startAccel(): Promise<void> {
    this.accelMessage = '';
    this.accelStatus = 'Iniciando...';
    this.accelStatusKind = 'warn';
    this.cdr.markForCheck();
    const ok = await this.motion.startAccelerometer(
      (reading) => {
        this.accel = reading;
        this.accelRunning = true;
        this.accelStatus = 'Activo';
        this.accelStatusKind = 'ok';
        this.cdr.markForCheck();
      },
      (msg) => {
        this.accelMessage = msg;
        this.accelStatus = 'No disponible';
        this.accelStatusKind = 'error';
        this.accelRunning = false;
        this.cdr.markForCheck();
      },
    );
    if (!ok) {
      this.accelRunning = false;
      if (!this.accelMessage) {
        this.accelMessage = 'No se pudo iniciar el acelerómetro.';
      }
      this.accelStatus = 'No disponible';
      this.accelStatusKind = 'error';
      this.cdr.markForCheck();
    } else {
      this.accelRunning = true;
      this.accelStatus = 'Esperando datos...';
      this.accelStatusKind = 'warn';
      this.cdr.markForCheck();
    }
  }

  private async stopAccel(): Promise<void> {
    await this.motion.stopAccelerometer();
    this.accelRunning = false;
    this.accelStatus = 'Detenido';
    this.accelStatusKind = 'idle';
    this.cdr.markForCheck();
  }
}





