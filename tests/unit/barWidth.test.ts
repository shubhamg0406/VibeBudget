import { expect, it } from "vitest";
import { barWidth } from "../../src/utils/barWidth";

it.each([[0, "0%"], [-12, "0%"], [undefined, "0%"], [null, "0%"], [NaN, "0%"], [0.01, "4%"], [4, "4%"], [37.5, "37.5%"], [100, "100%"], [250, "100%"], [Infinity, "100%"]])("shows %s as %s", (percent, width) => {
  expect(barWidth(percent)).toBe(width);
});
