require('dotenv').config();
const fs = require('fs').promises;
const path = require('path');
const webSearchService = require('./services/websearch.service');
const logger = require('./utils/logger');

/**
 * Parse test cases from extraction-tests.txt
 */
function parseTestCases(fileContent) {
  const testCases = [];
  const blocks = fileContent.split('================================================================================');

  for (const block of blocks) {
    if (!block.trim() || !block.includes('EXTRACTED INFO:')) continue;

    try {
      // Extract JSON data
      const jsonMatch = block.match(/EXTRACTED INFO:\s*({[\s\S]*?})/);
      const linkMatch = block.match(/EXPECTED RESULT LINK:\s*(https:\/\/www\.saq\.com\/en\/\d+)/);

      if (jsonMatch && linkMatch) {
        const extractedInfo = JSON.parse(jsonMatch[1]);
        const expectedLink = linkMatch[1];
        const expectedId = expectedLink.match(/\/(\d+)$/)[1];

        testCases.push({
          extractedInfo,
          expectedLink,
          expectedId
        });
      }
    } catch (err) {
      logger.debug('Error parsing test case block:', err.message);
    }
  }

  return testCases;
}

/**
 * Run a single test case
 */
async function runTestCase(testCase, index) {
  const { extractedInfo, expectedLink, expectedId } = testCase;

  console.log('\n' + '='.repeat(80));
  console.log(`TEST CASE ${index + 1}`);
  console.log('='.repeat(80));
  console.log('Wine:', extractedInfo.wineName);
  console.log('Winery:', extractedInfo.winery);
  console.log('Grape:', extractedInfo.grapeVarieties);
  console.log('Region:', extractedInfo.region);
  console.log('Country:', extractedInfo.country);
  console.log('Expected:', expectedLink);
  console.log('-'.repeat(80));

  try {
    const results = await webSearchService.searchSAQ(
      extractedInfo.wineName,
      extractedInfo.winery,
      extractedInfo.grapeVarieties,
      {
        vintage: extractedInfo.vintage,
        region: extractedInfo.region,
        country: extractedInfo.country,
        wineType: extractedInfo.wineType
      }
    );

    if (!results || results.length === 0) {
      console.log('❌ FAILED: No results found');
      return { success: false, reason: 'No results' };
    }

    const foundLink = results[0].link;
    const foundId = foundLink.match(/\/(\d+)$/)?.[1];

    console.log('Found:', foundLink);

    if (foundId === expectedId) {
      console.log('✅ SUCCESS: Exact match!');
      return { success: true };
    } else {
      console.log(`❌ FAILED: Found ${foundId}, expected ${expectedId}`);
      return { success: false, reason: `Wrong product: ${foundId} vs ${expectedId}` };
    }

  } catch (error) {
    console.log('❌ ERROR:', error.message);
    return { success: false, reason: error.message };
  }
}

/**
 * Main test runner
 */
async function runAllTests() {
  console.log('\n');
  console.log('╔' + '═'.repeat(78) + '╗');
  console.log('║' + ' '.repeat(20) + 'SAQ SEARCH TEST SUITE' + ' '.repeat(37) + '║');
  console.log('╚' + '═'.repeat(78) + '╝');

  try {
    // Read test file
    const testFilePath = path.join(__dirname, 'uploads', 'extraction-tests.txt');
    const fileContent = await fs.readFile(testFilePath, 'utf8');

    // Parse test cases
    const testCases = parseTestCases(fileContent);
    console.log(`\nLoaded ${testCases.length} test cases\n`);

    if (testCases.length === 0) {
      console.log('❌ No test cases found in file');
      return;
    }

    // Run all tests
    const results = [];
    for (let i = 0; i < testCases.length; i++) {
      const result = await runTestCase(testCases[i], i);
      results.push({
        testCase: testCases[i],
        ...result
      });

      // Delay between tests to avoid rate limiting
      if (i < testCases.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }

    // Print summary
    console.log('\n' + '='.repeat(80));
    console.log('TEST SUMMARY');
    console.log('='.repeat(80));

    const passed = results.filter(r => r.success).length;
    const failed = results.filter(r => !r.success).length;

    console.log(`Total: ${results.length}`);
    console.log(`✅ Passed: ${passed} (${Math.round(passed/results.length * 100)}%)`);
    console.log(`❌ Failed: ${failed} (${Math.round(failed/results.length * 100)}%)`);

    if (failed > 0) {
      console.log('\nFailed test details:');
      results.forEach((result, i) => {
        if (!result.success) {
          console.log(`\n${i + 1}. ${result.testCase.extractedInfo.wineName}`);
          console.log(`   Winery: ${result.testCase.extractedInfo.winery}`);
          console.log(`   Expected: ${result.testCase.expectedLink}`);
          console.log(`   Reason: ${result.reason}`);
        }
      });
    }

    console.log('\n' + '='.repeat(80));

  } catch (error) {
    console.error('Error running tests:', error.message);
    console.error(error.stack);
  }
}

// Run tests
runAllTests().then(() => {
  console.log('\nTest suite completed');
  process.exit(0);
}).catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
