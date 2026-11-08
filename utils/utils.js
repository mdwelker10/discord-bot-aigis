const config = require('./config.js');
const fs = require('fs');
const path = require('path');
const db = require('../database/db.js');
const axios = require('axios');
const AigisError = require('./AigisError.js');
const { spawn } = require("child_process");

/** Will clean the temp directory if the number of files is greater than config.get('TEMP_MAX_LENGTH') */
exports.cleanTemp = () => {
  const len = fs.readdirSync(config.TEMP_PATH).length;
  if (len >= config.get('TEMP_MAX_LENGTH')) {
    for (const file of fs.readdirSync(config.TEMP_PATH)) {
      fs.unlinkSync(path.join(config.TEMP_PATH, file));
    }
  }
}

/** Will clean the downloads directory if it takes up more storage space than config.get('DOWNLOADS_MAX_SIZE') */
exports.cleanDownloads = () => {
  const dirSize = fs.readdirSync(config.get('DOWNLOAD_PATH')).reduce((acc, file) => {
    return acc + fs.statSync(path.join(config.get('DOWNLOAD_PATH'), file)).size;
  }, 0);
  if (dirSize >= config.get('DOWNLOADS_MAX_SIZE')) {
    for (const file of fs.readdirSync(config.get('DOWNLOAD_PATH'))) {
      fs.unlinkSync(path.join(config.get('DOWNLOAD_PATH'), file));
    }
  }
}

/**
 * Returns the guild config object from the database, or null if it doesn't exist
 * @param {*} guildId The ID of the guild to get the config for
 * @returns {Promise<Object|null>} The guild config object from the database, or null if it doesn't exist
 */
exports.getGuildConfig = async (guildId) => {
  const server = await db.findOne(config.get('DB_NAME'), 'config', { 'guild_id': guildId });
  return server ?? null;
}

/**
 * Download an image from a given URL and save it to a given path
 * @param {*} url The URL to download the image from
 * @param {*} savepath The path to save the image to
 * @param {*} referer The referer header to set if necessary. If this value is truthy then it will be passed along with a user agent header
 * @returns {Promise<void>} A promise that resolves when the image is downloaded or rejects if an issue occurs
 */
exports.downloadImage = async (url, savepath, referer = null) => {
  if (savepath.includes(config.TEMP_PATH)) {
    exports.cleanTemp();
  }
  let obj = { responseType: 'stream' };
  if (referer) {
    obj['headers'] = { 'User-Agent': config.get('USER_AGENT'), 'Referer': referer };
  }
  const res = await axios.get(url, obj);
  const writer = fs.createWriteStream(savepath, { autoClose: true, flags: 'w+' });
  res.data.pipe(writer);
  return new Promise((resolve, reject) => {
    writer.on('finish', () => {
      resolve(); //for manga being followed (attachment is manually built later)
    });
    writer.on('error', (err) => {
      console.error(err);
      reject();
    });
  });
}

/**
 * returns a map of filename -> folder/filename for all non-admin command files. 
 * By default includes an "all" entry to represetn an all commands selection options
 * */
exports.getCommandNames = (ignoreAllEntry = false) => {
  commands = ignoreAllEntry ? {} : { all: 'all' };
  const foldersPath = path.join(__dirname, '..', 'commands');
  const commandFolders = fs.readdirSync(foldersPath).filter(folder => folder !== 'admin');
  for (const folder of commandFolders) {
    const commandsPath = path.join(foldersPath, folder);
    const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));
    for (const file of commandFiles) {
      const commandName = file.split('.')[0];
      commands[commandName] = `${folder}/${commandName}`;
    }
  }
  return commands;
}

/** Uses config.get('DEVELOPER_IDS') to determine if a given ID is a developer */
exports.isDeveloper = (userId) => {
  return config.get('DEVELOPER_IDS').split(',').includes(userId);
}

/**
 * Check if the user can execute a privileged command by seeing if they have the appropriate role for the command.
 * Throws an AigisError if the role no longer exists or an error occurs while checking.
 * Will look at the given field name in the guild config to see if the user has the role in that field
 * @param {*} guildMember A GuildMember object representing the user as a member of the guild in question. This can be obtained via interaction.member
 * @param {*} guildConfig The guild config object for the guild in question
 * @param {*} field_name The name of the field to check for in the guild config object
 * @returns {Promise<boolean>} A promise that resolves to true if the user has the appropriate role, or false if they do not
 */
exports.checkPermission = async (guildMember, guildConfig, field_name) => {
  const roleId = guildConfig[field_name];
  if (roleId == guildConfig.guild_id) {
    return true;
  }
  //ensure role still exists
  try {
    let exists = await guildMember.guild.roles.fetch(roleId);
    if (!exists) {
      console.warn(`Privileged role ${roleId} no longer exists in guild ${guildMember.guild.id}. Checking field ${field_name}.`);
      throw new AigisError('the necessary role no longer exists in this server.');
    }
    return guildMember.roles.cache.some(r => r.id == roleId);
  } catch (err) {
    console.error(`Error checking user ${guildMember.id} for privileged permissions in guild ${guildMember.guild.id}:\n ${err}`);
    if (err instanceof AigisError) {
      throw err;
    }
    throw new AigisError('an error occurred while checking your permissions. Ask for help from one of my developers if this continues.');
  }
}

/** Convert a number to a string with commas. Works with BigNumber objects */
exports.numberToString = (num) => {
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ","); //copilot magic idk what this is but it works
}

exports.runCommand = (command, args) => {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args);
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', data => {
      stdout += data;
    });
    child.stderr.on('data', data => {
      stderr += data;
    });
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) {
        resolve(stdout);
      } else {
        reject(new Error(stderr));
      }
    });
  });
}