import path from "node:path";

/**
 * Suffix for per-instance Windows named pipes, derived from the run-file
 * location. Must stay identical to the daemon's runfile.PipeSuffix (Go):
 * the supervisor pipe name is computed on both sides independently.
 *
 *   ~/.ao/running.json           → ""               (installed AO, unchanged)
 *   ~/.ao/dev/running.json       → "-dev"           (AO dev, unchanged)
 *   ~/.orkestra/running.json     → "--orkestra"
 *   ~/.orkestra/dev/running.json → "--orkestra-dev" (distinct from AO dev)
 */
export function pipeSuffixFromRunFile(runFilePath: string | null, pathImpl: path.PlatformPath = path): string {
	if (!runFilePath) return "";
	const dir = pathImpl.dirname(runFilePath);
	const base = pathImpl.basename(dir);
	if (base === ".ao" || base === "." || base === "") return "";
	const parent = pathImpl.basename(pathImpl.dirname(dir));
	const name = parent.startsWith(".") && parent !== ".ao" && parent !== "." ? `${parent}-${base}` : base;
	return "-" + name.replace(/[^a-zA-Z0-9-]/g, "-");
}

export function supervisorPipeFromRunFile(runFilePath: string | null, pathImpl: path.PlatformPath = path): string {
	return "\\\\.\\pipe\\ao-supervise" + pipeSuffixFromRunFile(runFilePath, pathImpl);
}
