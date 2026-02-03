const questions = [
  "Provide company names and last entry of driver name for vehicle YR5741X",
  "Is the vehicle YR5741X under warranty?",
  "What is the list details of the warranty for YR5741X – type, end mileage and end date?",
  "Is the vehicle YR5741X under any service contract?",
  "What is the list details of the contract for YR5741X – type of contract, end mileage, end date and the sales person code?",
  "What's the number of counts of servicing completed in the contract against the given number in the contract for YR5741X?",
  "What's the number of counts of parts consumption against the parts entitlement for YR5741X?",
  "If there is no current contract for YR5741X, list the details of the last contract – type of contract, end date and the sales person code",
  "When was last servicing carried out and the mileage at that time for YR5741X?",
  "By how much has the mileage and servicing time interval overdue or to be due for YR5741X, when comparing against the current mileage and date?",
  "Please display information for YR5741X – The Actual Average Interval of Servicing Mileage of this vehicle vs Servicing Standard. The Actual Average Interval of Servicing Period in terms of month of this vehicle vs Servicing Standard.",
  "Which type of servicing should be carried out today for YR5741X if is overdue or the type to be carried out in next servicing if is not due?"
];

async function runTests() {
  const baseUrl = process.env.BASE_URL || 'http://10.88.0.69:3000';

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    console.log(`\n${'='.repeat(80)}`);
    console.log(`Q${i + 1}: ${q}`);
    console.log('='.repeat(80));

    try {
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q })
      });

      const data = await res.json();
      console.log(`\nResponse (HTTP ${res.status}):`);
      console.log(data.message || JSON.stringify(data, null, 2));
    } catch (err) {
      console.log(`\nError: ${err.message}`);
    }
  }
}

runTests();
