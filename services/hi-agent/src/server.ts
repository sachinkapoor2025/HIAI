import { listen } from "../../shared/http.ts";
import { handleHiRequest } from "./handler.ts";

const PORT = Number(process.env.HI_PORT ?? 8790);

listen("HI Agent", PORT, (req, res) => handleHiRequest(req, res, PORT));
