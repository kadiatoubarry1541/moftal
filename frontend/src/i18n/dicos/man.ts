import base from "../tr-man";
import { lotsDe } from "../lots";

export default { ...lotsDe(2), ...base } as Record<string, string>;
