const { exec } = require('child_process');
const path = require('path');

// Change to the project directory
process.chdir(__dirname);

// Start the Next.js server
const next = exec('npx next start -p 3000', (error, stdout, stderr) => {
    if (error) {
        console.error(`Error: ${error.message}`);
        return;
    }
    if (stderr) {
        console.error(`stderr: ${stderr}`);
    }
    console.log(`stdout: ${stdout}`);
});

next.stdout.on('data', (data) => {
    console.log(data);
});

next.stderr.on('data', (data) => {
    console.error(data);
});
