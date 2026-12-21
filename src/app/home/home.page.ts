import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { StorageService } from '../services/storage.service';

@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  standalone: false,
})
export class HomePage {
  private readonly router = inject(Router);
  private readonly storage = inject(StorageService);

  begin(): void {
    void this.router.navigateByUrl(this.storage.getProfile() ? '/main' : '/profile');
  }
}
