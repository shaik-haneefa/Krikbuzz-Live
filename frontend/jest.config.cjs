module.exports = {
  testEnvironment: 'jsdom',
  transform: {
    '^.+\\.(js|jsx)$': 'babel-jest'
  },
  moduleNameMapper: {
    '\\.(css|less|scss|sass)$': 'identity-obj-proxy',
    '(^|/)env$': '<rootDir>/src/__mocks__/envMock.js'
  },
  setupFilesAfterEnv: ['<rootDir>/src/setupTests.js']
};
