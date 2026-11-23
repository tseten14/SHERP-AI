import {test,expect} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("home explains the offer and audience paths; map reveal is keyboard operable",async({page})=>{
 await page.goto("/");
 await expect(page.getByRole("heading",{name:/Find the gaps/i})).toBeVisible();
 await expect(page.getByRole("link",{name:/Development organizations/i})).toBeVisible();
 const slider=page.getByRole("slider",{name:"Show review candidates"});
 await slider.focus();await page.keyboard.press("ArrowRight");
 await expect(slider).toHaveValue("55");
 await page.getByRole("button",{name:"Low-bandwidth view"}).click();
 await expect(page.getByRole("button",{name:"Enable reveal"})).toBeVisible();
});

test("visitor can open a case study and its limitations",async({page})=>{
 await page.goto("/");await page.getByRole("link",{name:"Building-footprint gap review"}).click();
 await expect(page.getByRole("heading",{name:"Building-footprint gap review"})).toBeVisible();
 await expect(page.getByRole("heading",{name:"Limits"})).toBeVisible();
 await expect(page.getByRole("button",{name:"Confirm candidate"})).toBeVisible();
});

test("pilot form test mode and theme toggle work",async({page})=>{
 await page.goto("/contact");
 await page.getByLabel("Your name").fill("Test Reviewer");
 await page.getByLabel("What are you trying to map, measure, or decide?").fill("Check the sample workflow.");
 await page.getByLabel("I understand this test form does not send data yet.").check();
 await page.getByRole("button",{name:"Preview request"}).click();
 await expect(page.getByRole("heading",{name:"Test submission recorded in this page"})).toBeVisible();
 await page.getByRole("button",{name:"Edit request"}).click();
 await page.evaluate(()=>{document.documentElement.dataset.theme="light";});
 await page.getByRole("button",{name:"Toggle color theme"}).click();
 await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
});

test("homepage has no serious axe violations",async({page})=>{
 await page.goto("/");
 const result=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
 expect(result.violations).toEqual([]);
});

test("building review case has no serious axe violations",async({page})=>{
 await page.goto("/work/molokai-footprints");
 const result=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
 expect(result.violations).toEqual([]);
});

test("capture requested responsive theme matrix",async({page})=>{
 for(const width of [375,768,1440])for(const theme of ["light","dark"]){
  await page.setViewportSize({width,height:1000});
  await page.goto("/");
  await page.evaluate(value=>{document.documentElement.dataset.theme=value;localStorage.setItem("sherpai-theme",value);},theme);
  await expect(page.locator(".map-card")).toBeVisible();
  await page.screenshot({path:`test-results/screens/${width}-${theme}.png`,fullPage:true,animations:"disabled"});
 }
});
