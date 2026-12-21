import { NgModule } from '@angular/core';
import { PreloadAllModules, RouterModule, Routes } from '@angular/router';

const routes: Routes = [
  { path: 'welcome', loadChildren: () => import('./home/home.module').then(m => m.HomePageModule) },
  { path: 'profile', loadComponent: () => import('./pages/profile/profile.page').then(m => m.ProfilePage) },
  { path: 'main', loadComponent: () => import('./pages/main/main.page').then(m => m.MainPage) },
  { path: 'connection', loadComponent: () => import('./pages/connection/connection.page').then(m => m.ConnectionPage) },
  { path: 'search', loadComponent: () => import('./pages/search/search.page').then(m => m.SearchPage) },
  { path: 'chat/:deviceId', loadComponent: () => import('./pages/chat/chat.page').then(m => m.ChatPage) },
  { path: 'settings', loadComponent: () => import('./pages/settings/settings.page').then(m => m.SettingsPage) },
  { path: 'location-sensors', loadComponent: () => import('./pages/location-sensors/location-sensors.page').then(m => m.LocationSensorsPage) },
  {
    path: '',
    redirectTo: 'welcome',
    pathMatch: 'full'
  },
];

@NgModule({
  imports: [
    RouterModule.forRoot(routes, { preloadingStrategy: PreloadAllModules })
  ],
  exports: [RouterModule]
})
export class AppRoutingModule { }

