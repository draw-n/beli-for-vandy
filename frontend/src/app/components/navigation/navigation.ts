import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { finalize } from 'rxjs';
import { AuthService } from '../../auth.service';
import { AuthSessionService } from '../../auth-session.service';

@Component({
  selector: 'app-navigation',
  imports: [RouterLink, RouterLinkActive, MatButtonModule, MatIconModule],
  templateUrl: './navigation.html',
  styleUrl: './navigation.css',
})
export class Navigation {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly authSession = inject(AuthSessionService);
  loggingOut = false;
  logoutMessage = '';

  logout(): void {
    if (this.loggingOut) return;
    this.loggingOut = true;
    this.logoutMessage = '';
    this.authSession.logout().pipe(
      finalize(() => this.loggingOut = false),
    ).subscribe({
      next: () => void this.router.navigate(['/login']),
      error: () => {
        this.logoutMessage = 'Could not log out. Your session is still active; please retry.';
      },
    });
  }
}
