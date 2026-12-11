const { csvCell } = require("../services/workspaceGuestImport");

// Reads one exported cell back the way a spreadsheet would.
const unquote = (out) => (out.startsWith("\"") ? out.slice(1, -1).replace(/""/g, "\"") : out);

describe("guest export cells", () => {
  test.each([
    ["=HYPERLINK(\"http://x\")"], ["+1+1"], ["-2+3"], ["@SUM(A1)"], ["\t=1"], ["\r=1"], ["\n=1"],
    ["  =cmd|' /C calc'!A0"], [" =1"], ["＝1+1"], ["＋1"], ["＠SUM(A1)"],
  ])("neutralises formula-like value %j", (value) => {
    const parsed = unquote(csvCell(value));
    expect(parsed.startsWith("'")).toBe(true);
    expect(parsed.slice(1)).toBe(value);
  });
  test("leaves ordinary values alone and quotes delimiters", () => {
    expect(csvCell("Ada Obi")).toBe("Ada Obi");
    expect(csvCell("2348012345678")).toBe("2348012345678");
    expect(csvCell("Dear Ada, welcome")).toBe("\"Dear Ada, welcome\"");
    expect(csvCell("Say \"hi\"")).toBe("\"Say \"\"hi\"\"\"");
    expect(csvCell(null)).toBe("");
  });
});
