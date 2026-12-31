import {assertEquals} from "jsr:@std/assert@1";
import {isWithinReminderWindow} from "./core.ts";
Deno.test("reminder window accepts the scheduled minute",()=>assertEquals(isWithinReminderWindow("18:00","18:00"),true));
Deno.test("reminder window accepts delayed five and fifteen minute runs",()=>{assertEquals(isWithinReminderWindow("18:05","18:00"),true);assertEquals(isWithinReminderWindow("18:15","18:00"),true);});
Deno.test("reminder window rejects early and late runs",()=>{assertEquals(isWithinReminderWindow("17:59","18:00"),false);assertEquals(isWithinReminderWindow("18:16","18:00"),false);});
Deno.test("reminder window rejects malformed times",()=>{assertEquals(isWithinReminderWindow("24:00","18:00"),false);assertEquals(isWithinReminderWindow("18:00","nope"),false);});
