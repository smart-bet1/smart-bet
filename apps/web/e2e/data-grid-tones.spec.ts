import { expect, test } from "@playwright/test";
import { gotoHydrated, ru } from "./support.ts";

const t = ru.DevUiGridPage;

for (const theme of ["light", "dark"] as const) {
  test(`cell tones render in the ${theme} theme at both densities`, async ({ page }, testInfo) => {
    await gotoHydrated(page, "/dev/ui/grid");
    const section = page.locator(`section.${theme}`);
    const tables = section.getByRole("table", { name: t.tones.title, exact: true });
    await expect(tables).toHaveCount(2);
    for (const table of await tables.all()) {
      for (const tone of [
        "win",
        "positive",
        "negative",
        "half-win",
        "half-loss",
        "void",
      ] as const) {
        const row = table
          .getByRole("row")
          .filter({ has: page.getByRole("cell", { name: t.tones[tone], exact: true }) });
        const cell = row.locator(`td[data-tone="${tone}"]`);
        await expect(cell).toBeVisible();
        if (tone === "half-win" || tone === "half-loss" || tone === "void") {
          const matchesTokens = await cell.evaluate((element, name) => {
            const styles = getComputedStyle(element);
            const probe = document.createElement("span");
            probe.style.backgroundColor = `var(--${name})`;
            probe.style.color = `var(--${name}-foreground)`;
            element.append(probe);
            const expected = getComputedStyle(probe);
            const matches =
              styles.backgroundColor === expected.backgroundColor &&
              styles.color === expected.color;
            probe.remove();
            return matches;
          }, tone);
          expect(matchesTokens).toBe(true);
        }
      }
      await expect(table.locator('td[data-tone="half-win"]')).toHaveCSS(
        "text-decoration-style",
        "dashed",
      );
      await expect(table.locator('td[data-tone="half-loss"]')).toHaveCSS(
        "text-decoration-style",
        "dotted",
      );
      await expect(table.locator('td[data-tone="void"]')).toHaveCSS("font-style", "italic");
    }
    const screenshot = testInfo.outputPath(`cell-tones-${theme}.png`);
    await tables.first().screenshot({ path: screenshot });
    await testInfo.attach(`cell-tones-${theme}`, { path: screenshot, contentType: "image/png" });
  });
}
