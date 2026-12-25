import base from "../ar-ecole";
import { lotsDe } from "../lots";

export default { ...lotsDe(1), ...base } as Record<string, string>;
