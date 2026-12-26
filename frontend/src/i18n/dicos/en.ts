import base from "../tr-en";
import { lotsDe } from "../lots";

export default { ...lotsDe(0), ...base } as Record<string, string>;
