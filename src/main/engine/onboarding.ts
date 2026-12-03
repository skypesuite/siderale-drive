// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import fs from 'node:fs';
import path from 'node:path';
import type { OnboardingState } from '../../shared/types';

interface OnboardingFile extends OnboardingState {
  updatedAt: number;
}

export class OnboardingService {
  private readonly file: string;
  private state: OnboardingFile = { completed: false, encryptionChoiceMade: false, updatedAt: 0 };

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'onboarding.json');
    try {
      if (fs.existsSync(this.file)) {
        const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as OnboardingFile;
        this.state = {
          completed: Boolean(parsed.completed),
          encryptionChoiceMade: Boolean(parsed.encryptionChoiceMade),
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
        };
      }
    } catch {
      /* first run */
    }
  }

  get(): OnboardingState {
    return { completed: this.state.completed, encryptionChoiceMade: this.state.encryptionChoiceMade };
  }

  complete(encryptionEnabled: boolean): void {
    this.state = { completed: true, encryptionChoiceMade: true, updatedAt: Date.now() };
    fs.writeFileSync(this.file, JSON.stringify(this.state, null, 2), 'utf8');
    void encryptionEnabled;
  }

  reset(): void {
    this.state = { completed: false, encryptionChoiceMade: false, updatedAt: Date.now() };
    try {
      fs.rmSync(this.file, { force: true });
    } catch {
      /* ignore */
    }
  }
}
