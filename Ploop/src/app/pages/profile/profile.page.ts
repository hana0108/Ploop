import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { StorageService } from '../../services/storage.service';

@Component({
  standalone: true,
  imports: [IonContent, IonIcon, CommonModule, FormsModule, RouterModule],
  templateUrl: './profile.page.html',
  styleUrl: './profile.page.scss',
})
export class ProfilePage {
  private readonly storage = inject(StorageService);
  private readonly router = inject(Router);
  private readonly changeDetector = inject(ChangeDetectorRef);
  name = '';
  image = '';

  get deviceId(): string {
    return this.storage.getOrCreateDeviceId();
  }

  constructor() {
    const profile = this.storage.getProfile();
    this.name = profile?.name ?? '';
    this.image = profile?.image ?? '';
  }

  chooseImage(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      this.image = String(reader.result);
      this.changeDetector.markForCheck();
    };
    reader.readAsDataURL(file);
  }

  save(): void {
    if (!this.name.trim()) return;
    this.storage.saveProfile({
      name: this.name.trim(),
      image: this.image,
      deviceId: this.storage.getOrCreateDeviceId(),
    });
    void this.router.navigateByUrl('/main');
  }
}
