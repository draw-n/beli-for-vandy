import { Routes } from '@angular/router';

import { LoginComponent } from './login/login';
import { Register } from './register/register';
import { Locations } from './locations/locations';
import { LocationProfile } from './location-profile/location-profile';
import { Profile } from './user-profile/user-profile';
import { FriendsComponent } from './friends/friends';
import { FavoriteDishesPage } from './favorite-dishes/favorite-dishes';
import { RankingsPage } from './rankings/rankings';
import { authGuard, guestGuard, moderatorGuard, adminGuard } from './auth.guards';
import { ModerationDashboard } from './moderation/moderation';
import { FriendFeed } from './friend-feed/friend-feed';
import { ManageAccount } from './manage-account/manage-account';

export const routes: Routes = [
  {
    path: '',
    redirectTo: 'login',
    pathMatch: 'full',
  },
  {
    path: 'login',
    canActivate: [guestGuard],
    component: LoginComponent,
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    component: Register,
  },
  {
    path: 'locations',
    component: Locations,
  },
  {
    path: 'locations/:id',
    component: LocationProfile,
  },
  {
    path: 'profile',
    canActivate: [authGuard],
    component: Profile,
  },
  {
    path: 'manage-account',
    canActivate: [authGuard],
    component: ManageAccount,
  },
  {
    path: 'users/:id',
    canActivate: [authGuard],
    component: Profile,
  },
  {
    path: 'profile/:id',
    canActivate: [authGuard],
    component: Profile,
  },
  {
    path: 'friends',
    canActivate: [authGuard],
    component: FriendsComponent,
  },
  {
    path: 'friend-feed',
    canActivate: [authGuard],
    component: FriendFeed,
  },
  {
    path: 'favorite-dishes',
    canActivate: [authGuard],
    component: FavoriteDishesPage,
  },
  {
    path: 'rankings',
    canActivate: [authGuard],
    component: RankingsPage,
  },
  {
    path: 'moderation',
    component: ModerationDashboard,
    canActivate: [moderatorGuard],
  },
  {
    path: 'admin',
    component: ModerationDashboard,
    canActivate: [adminGuard],
  },
  {
    path: '**',
    redirectTo: 'login',
  },
];
