import base from "../tr-pul";
import { lotsDe } from "../lots";

export default { ...lotsDe(3), ...base } as Record<string, string>;
