const { MongoClient } = require('mongodb');
const logger = require('../utils/logger');

let db = null;
let client = null;

async function connectToMongo() {
  try {
    const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017';
    client = new MongoClient(uri);
    
    await client.connect();
    db = client.db(process.env.DB_NAME || 'wine_database');
    
    // Verify collection exists or create it
    const collections = await db.listCollections({ name: 'ScannedWine' }).toArray();
    if (collections.length === 0) {
      await db.createCollection('ScannedWine');
      logger.info('Created "ScannedWine" collection');
    }

    // Create indexes with proper error handling and sparse option
    const wineCollection = db.collection('ScannedWine');
    const indexResults = {
      success: [],
      failed: []
    };

    const indexes = [
      { key: { lastUpdate: -1 }, name: 'lastUpdate', sparse: false },
      { key: { name: 1, winery: 1 }, name: 'nameWinery', sparse: true },
      { key: { vintage: 1 }, name: 'vintage', sparse: true },
      { key: { country: 1, region: 1 }, name: 'countryRegion', sparse: true }
    ];

    for (const index of indexes) {
      try {
        await wineCollection.createIndex(
          index.key,
          {
            name: index.name,
            sparse: index.sparse,
            background: true
          }
        );
        indexResults.success.push(index.name);
        logger.success(`✓ Created index: ${index.name}`);
      } catch (error) {
        indexResults.failed.push({ name: index.name, error: error.message });
        logger.error(`✗ Failed to create index ${index.name}:`, error.message);
      }
    }

    // Log summary
    logger.info(`Indexes created: ${indexResults.success.length}/${indexes.length}`);
    if (indexResults.failed.length > 0) {
      logger.warn(`${indexResults.failed.length} indexes failed to create`);
      logger.warn('Failed indexes:', indexResults.failed.map(f => f.name).join(', '));
    }

    logger.success('Connected to MongoDB');
    logger.info(`Database: ${process.env.DB_NAME || 'Wine'}`);
    logger.info(`Collection: ScannedWine`);

    return db;
  } catch (error) {
    logger.error('MongoDB connection error:', error.message);
    logger.warn('App will run but wines won\'t be saved to database');
    return null;
  }
}

function getDb() {
  if (!db) {
    logger.warn('Database not connected');
  }
  return db;
}

function getCollection(collectionName = 'ScannedWine') {
  if (!db) {
    logger.warn('Database not connected');
    return null;
  }
  return db.collection(collectionName);
}

async function closeConnection() {
  if (client) {
    await client.close();
    logger.success('MongoDB connection closed');
  }
}

module.exports = {
  connectToMongo,
  getDb,
  getCollection,
  closeConnection
};