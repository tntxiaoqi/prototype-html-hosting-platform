import { z } from "zod";

export const emailAddress = z.email().max(254).refine((address) => address.indexOf("@") <= 64);
