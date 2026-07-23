import { expect, type Locator, type Page } from '@playwright/test';

export class SauceDemoLoginPage {
  readonly page: Page;
  readonly usernameInput: Locator;
  readonly passwordInput: Locator;
  readonly loginButton: Locator;
  readonly inventoryList: Locator;
  readonly productsTitle: Locator;
  readonly errorBanner: Locator;

  constructor(page: Page) {
    this.page = page;
    this.usernameInput = page.locator('#user-name');
    this.passwordInput = page.locator('#password');
    this.loginButton = page.locator('#login-button');
    this.inventoryList = page.locator('.inventory_list');
    this.productsTitle = page.getByText('Products');
    this.errorBanner = page.locator('[data-test="error"]');
  }

  async openLoginPage(): Promise<void> {
    await this.page.goto('/');
  }

  async assertLoginPageIsVisible(): Promise<void> {
    await expect(this.usernameInput).toBeVisible();
    await expect(this.passwordInput).toBeVisible();
    await expect(this.loginButton).toBeVisible();
  }

  async fillUsername(value: string): Promise<void> {
    await this.usernameInput.fill(value);
  }

  async fillPassword(value: string): Promise<void> {
    await this.passwordInput.fill(value);
  }

  async clickLogin(): Promise<void> {
    await this.loginButton.click();
  }

  async assertNoLoginError(): Promise<void> {
    await expect(this.errorBanner).toHaveCount(0);
  }

  async assertInventoryIsVisible(): Promise<void> {
    await expect(this.page).toHaveURL(/\/inventory\.html$/);
    await expect(this.inventoryList).toBeVisible();
    await expect(this.productsTitle).toBeVisible();
  }
}
