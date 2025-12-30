// Script to clear the chatbot cache via API
const http = require('http');

const options = {
    hostname: 'localhost',
    port: 3000, // Adjust if your chatbot runs on a different port
    path: '/api/cache-stats',
    method: 'DELETE',
    headers: {
        'Content-Type': 'application/json'
    }
};

console.log('🧹 Clearing chatbot cache...\n');

const req = http.request(options, (res) => {
    let data = '';

    res.on('data', (chunk) => {
        data += chunk;
    });

    res.on('end', () => {
        if (res.statusCode === 200) {
            console.log('✅ Cache cleared successfully!');
            console.log(data);
            console.log('\n💡 Now try searching for GBJ7969H again in the chatbot');
        } else {
            console.log(`❌ Failed to clear cache (Status: ${res.statusCode})`);
            console.log(data);
        }
    });
});

req.on('error', (error) => {
    console.error('❌ Error:', error.message);
    console.log('\n💡 Make sure the chatbot is running on localhost:3000');
    console.log('   Or manually restart the application to clear the cache');
});

req.end();
