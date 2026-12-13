/** Lets the promises behind an HTTP answer finish, then waits for the page to be drawn. */
export async function settle(fixture: { whenStable(): Promise<unknown> }): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
  await fixture.whenStable();
}
