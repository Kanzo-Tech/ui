import {
  Accordion,
  AccordionItem,
  AccordionContent,
  AccordionTrigger,
} from "@kanzo-tech/ui";

export default function Example() {
  return (
    <Accordion className="w-full max-w-md" collapsible defaultValue={["terms"]}>
      <AccordionItem value="terms">
        <AccordionTrigger>Terms</AccordionTrigger>
        <AccordionContent>
          Grade 5 — a writ, which needs a hall&apos;s seal and a written heir. Posted
          by Ash &amp; Company, out of Ashfall Reach, and six days overdue.
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="party">
        <AccordionTrigger>Party</AccordionTrigger>
        <AccordionContent>
          Dagfinn Roe, warden, and Solveig Marsh, sapper. Two names on a contract that
          wants four, and neither of them a cantor.
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="notes">
        <AccordionTrigger>Field notes</AccordionTrigger>
        <AccordionContent>
          Basilisks keep to quarries and cut stone. This is the second attempt, and the
          thing knows the route.
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
