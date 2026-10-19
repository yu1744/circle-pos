import { beforeMount } from "@playwright/experimental-ct-react/hooks";
import "../src/app/globals.css";
import { setFixtures, type Fixtures } from "../ui/mocks/fixtures";

/** テストから渡したデータを、差し替え版のフックが読む場所に置く。 */
beforeMount<Fixtures>(async ({ hooksConfig }) => { setFixtures(hooksConfig ?? {}); });
